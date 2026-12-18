import type { IncomingMessage, Server } from 'node:http';
import type { Duplex } from 'node:stream';
import { Injectable, Logger, type OnApplicationBootstrap, type OnApplicationShutdown } from '@nestjs/common';
import { HttpAdapterHost } from '@nestjs/core';
import pg from 'pg';
import { WebSocket, WebSocketServer } from 'ws';
import { AuthService } from '../auth/auth.service.js';
import { SESSION_COOKIE } from '../auth/auth.types.js';

export const WS_PATH = '/api/v1/ws';
const CHANNEL = 'trainflow_notifications';
const MAX_SOCKETS_PER_USER = 5;

interface Client {
  ws: WebSocket;
  token: string;
  alive: boolean;
}

/** Reads one cookie from a raw Cookie header. */
export function readCookie(header: string | undefined, name: string): string | null {
  for (const part of (header ?? '').split(';')) {
    const i = part.indexOf('=');
    if (i > 0 && part.slice(0, i).trim() === name) {
      try { return decodeURIComponent(part.slice(i + 1).trim()); } catch { return null; }
    }
  }
  return null;
}

/**
 * Pushes a tiny "something changed" hint to signed-in browsers over a WebSocket. It carries no data: the browser
 * reacts by asking the normal, permission-checked REST endpoint, so the socket can never leak anything.
 *
 * The hint comes from Postgres LISTEN/NOTIFY (see the notifications trigger), which fires only after commit and
 * works across several API instances without extra infrastructure.
 */
@Injectable()
export class RealtimeService implements OnApplicationBootstrap, OnApplicationShutdown {
  private readonly log = new Logger(RealtimeService.name);
  private readonly wss = new WebSocketServer({ noServer: true, maxPayload: 1024 });
  private readonly clients = new Map<string, Set<Client>>();
  private listener: pg.Client | null = null;
  private listening = false;
  private stopped = false;
  private timer: NodeJS.Timeout | null = null;
  private retry: NodeJS.Timeout | null = null;
  private server: Server | null = null;
  private onUpgrade = (req: IncomingMessage, socket: Duplex, head: Buffer) => void this.handleUpgrade(req, socket, head);

  constructor(
    private readonly adapterHost: HttpAdapterHost,
    private readonly auth: AuthService,
  ) {}

  private get recheckMs() { return Number(process.env.REALTIME_RECHECK_MS) || 30_000; }
  private get allowedOrigin() {
    try { return new URL(process.env.PUBLIC_WEB_URL ?? 'http://localhost:3000').origin; } catch { return 'http://localhost:3000'; }
  }

  onApplicationBootstrap() {
    this.server = this.adapterHost.httpAdapter.getHttpServer() as Server;
    this.server.on('upgrade', this.onUpgrade);
  }

  async onApplicationShutdown() {
    this.stopped = true;
    this.server?.off('upgrade', this.onUpgrade);
    if (this.timer) clearInterval(this.timer);
    if (this.retry) clearTimeout(this.retry);
    for (const set of this.clients.values()) for (const c of set) c.ws.terminate();
    this.clients.clear();
    this.wss.close();
    const l = this.listener;
    this.listener = null;
    await l?.end().catch(() => undefined);
  }

  private reject(socket: Duplex, status: number, text: string) {
    socket.write(`HTTP/1.1 ${status} ${text}\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`);
    socket.destroy();
  }

  private async handleUpgrade(req: IncomingMessage, socket: Duplex, head: Buffer) {
    socket.on('error', () => undefined); // a client that vanishes mid-handshake is not an error worth crashing for
    const path = new URL(req.url ?? '/', 'http://localhost').pathname;
    if (path !== WS_PATH) return this.reject(socket, 404, 'Not Found');
    // Browsers always send Origin on a WebSocket handshake and cookies ride along automatically, so without this
    // check any website could open a socket as the signed-in user (cross-site WebSocket hijacking).
    const origin = req.headers.origin;
    if (origin && origin !== this.allowedOrigin) return this.reject(socket, 403, 'Forbidden');

    const token = readCookie(req.headers.cookie, SESSION_COOKIE);
    let user = null;
    try { user = token ? await this.auth.validateSession(token) : null; } catch { return this.reject(socket, 503, 'Service Unavailable'); }
    if (!user || !token) return this.reject(socket, 401, 'Unauthorized');
    if (this.stopped) return this.reject(socket, 503, 'Service Unavailable');

    this.wss.handleUpgrade(req, socket, head, (ws) => {
      const client: Client = { ws, token, alive: true };
      let set = this.clients.get(user.id);
      if (!set) this.clients.set(user.id, (set = new Set()));
      set.add(client);
      // A user with many tabs open cannot hold unlimited sockets: the oldest one is closed.
      while (set.size > MAX_SOCKETS_PER_USER) {
        const oldest = set.values().next().value as Client;
        set.delete(oldest);
        oldest.ws.close(4000, 'Too many connections');
      }
      ws.on('pong', () => { client.alive = true; });
      ws.on('message', () => undefined); // the socket is one-way; anything the client sends is ignored
      ws.on('error', () => undefined);
      ws.on('close', () => {
        set.delete(client);
        if (set.size === 0 && this.clients.get(user.id) === set) this.clients.delete(user.id);
      });
      ws.send(JSON.stringify({ type: 'ready' }));
      this.startTimer();
      void this.startListening();
    });
  }

  /** Tell one user's open tabs that their notifications changed. */
  push(userId: string) {
    const set = this.clients.get(userId);
    if (!set) return;
    for (const c of set) if (c.ws.readyState === WebSocket.OPEN) c.ws.send(JSON.stringify({ type: 'notifications.changed' }));
  }

  private pushAll() {
    for (const id of this.clients.keys()) this.push(id);
  }

  // Keeps sockets honest: drops dead connections and closes any whose login has ended (logout, expiry, deactivation).
  private startTimer() {
    if (this.timer) return;
    this.timer = setInterval(() => void this.sweep(), this.recheckMs);
    this.timer.unref();
  }

  private async sweep() {
    for (const [userId, set] of [...this.clients]) {
      for (const c of [...set]) {
        if (!c.alive) { c.ws.terminate(); continue; }
        c.alive = false;
        c.ws.ping();
        let user = null;
        try { user = await this.auth.validateSession(c.token); } catch { continue; } // database hiccup: decide next round
        if (!user || user.id !== userId) c.ws.close(4401, 'Session ended');
      }
    }
  }

  private async startListening() {
    if (this.listening || this.stopped) return;
    this.listening = true;
    const client = new pg.Client({ connectionString: process.env.DATABASE_URL });
    client.on('notification', (m) => { if (m.channel === CHANNEL && m.payload) this.push(m.payload); });
    client.on('error', (e) => this.lost(client, e));
    client.on('end', () => this.lost(client));
    try {
      await client.connect();
      await client.query(`LISTEN ${CHANNEL}`);
      this.listener = client;
      this.pushAll(); // on (re)connect, hints sent while we were away are gone: tell everyone to refresh once
    } catch (e) {
      this.lost(client, e as Error);
    }
  }

  private lost(client: pg.Client, error?: Error) {
    if (this.listener !== client && this.listener !== null) return;
    if (error) this.log.warn(`Realtime listener lost: ${error.message}`);
    this.listener = null;
    this.listening = false;
    client.removeAllListeners();
    client.on('error', () => undefined);
    void client.end().catch(() => undefined);
    if (this.stopped || this.retry || this.clients.size === 0) return;
    this.retry = setTimeout(() => { this.retry = null; void this.startListening(); }, 2000);
    this.retry.unref();
  }
}
