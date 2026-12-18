import { randomUUID } from 'node:crypto';
import type { AddressInfo } from 'node:net';
import type { INestApplication } from '@nestjs/common';
import pg from 'pg';
import WebSocket from 'ws';
import { DEMO_PASSWORD, createTestApp } from './helpers.js';

const TAG = `rt-${randomUUID().slice(0, 8)}`;

describe('Realtime notifications over WebSocket (e2e, real Postgres)', () => {
  let app: INestApplication;
  let port: number;
  let pool: pg.Pool;
  const open: WebSocket[] = [];
  const made: string[] = [];

  async function login(email: string, password = DEMO_PASSWORD) {
    const r = await fetch(`http://127.0.0.1:${port}/api/v1/auth/login`, {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email, password }),
    });
    expect(r.status).toBe(200);
    const cookie = r.headers.getSetCookie()[0]!.split(';')[0]!;
    const id = ((await r.json()) as { data: { id: string } }).data.id;
    return { cookie, id };
  }

  // Other test files notify the demo accounts while these run, which would add messages to our counts. A private
  // trainer account that no other flow notifies keeps "exactly one message" assertions honest.
  async function privateUser(tag: string) {
    const admin = await login('admin@trainflow.test');
    const email = `rt-${TAG}-${tag}@example.test`;
    const r = await fetch(`http://127.0.0.1:${port}/api/v1/users`, {
      method: 'POST', headers: { 'content-type': 'application/json', cookie: admin.cookie },
      body: JSON.stringify({ email, fullName: `RT ${tag}`, role: 'TRAINER' }),
    });
    expect(r.status).toBe(201);
    const data = ((await r.json()) as { data: { id: string; temporaryPassword: string } }).data;
    made.push(data.id);
    return login(email, data.temporaryPassword);
  }

  const url = (path = '/api/v1/ws') => `ws://127.0.0.1:${port}${path}`;
  // Collects messages from the moment the socket exists, so none can be missed between "open" and the first listener.
  function connect(cookie: string | null, headers: Record<string, string> = {}) {
    const ws = new WebSocket(url(), { headers: { ...(cookie ? { cookie } : {}), ...headers } });
    open.push(ws);
    const messages: string[] = [];
    ws.on('message', (d) => messages.push(String(d)));
    return { ws, messages };
  }
  const opened = (ws: WebSocket) => new Promise<void>((res, rej) => { ws.once('open', () => res()); ws.once('error', rej); ws.once('unexpected-response', (_q, r) => rej(new Error(`status ${r.statusCode}`))); });
  const refused = (ws: WebSocket) => new Promise<number>((res) => {
    ws.once('unexpected-response', (_q, r) => res(r.statusCode ?? 0));
    ws.once('open', () => res(101));
    ws.once('error', () => undefined);
  });
  async function waitFor<T>(fn: () => T | false | undefined, ms = 5000): Promise<T> {
    const end = Date.now() + ms;
    for (;;) {
      const v = fn();
      if (v) return v;
      if (Date.now() > end) throw new Error('timed out');
      await new Promise((r) => setTimeout(r, 25));
    }
  }
  const quiet = (ms = 400) => new Promise((r) => setTimeout(r, ms));
  const insertNotification = (userId: string, c: pg.PoolClient | pg.Pool = pool) =>
    c.query(`INSERT INTO notifications (id, user_id, type, title) VALUES (gen_random_uuid(), $1, 'TEST', $2)`, [userId, TAG]);

  beforeAll(async () => {
    process.env.REALTIME_RECHECK_MS = '300';
    app = await createTestApp();
    await app.listen(0, '127.0.0.1');
    port = (app.getHttpServer().address() as AddressInfo).port;
    pool = new pg.Pool({ connectionString: process.env.DATABASE_URL, max: 3 });
  });
  afterAll(async () => {
    open.forEach((w) => w.terminate());
    await pool.query(`DELETE FROM notifications WHERE title = $1`, [TAG]);
    await pool.query(`UPDATE users SET is_active = false WHERE id = ANY($1::uuid[])`, [made]); // others stop notifying them first
    await pool.query(`DELETE FROM users WHERE id = ANY($1::uuid[])`, [made]);
    await pool.end();
    await app.close();
    delete process.env.REALTIME_RECHECK_MS;
  });

  it('refuses a connection with no login, a bad login, a foreign origin, or a wrong path', async () => {
    expect(await refused(connect(null).ws)).toBe(401);
    expect(await refused(connect('tf_session=not-a-real-token').ws)).toBe(401);
    const { cookie } = await login('admin@trainflow.test');
    expect(await refused(connect(cookie, { origin: 'https://evil.example' }).ws)).toBe(403);
    const wrong = new WebSocket(url('/api/v1/other'), { headers: { cookie } });
    open.push(wrong);
    expect(await refused(wrong)).toBe(404);
  });

  it('accepts the web app origin and says ready', async () => {
    const { cookie } = await login('admin@trainflow.test');
    const { ws, messages } = connect(cookie, { origin: process.env.PUBLIC_WEB_URL ?? 'http://localhost:3000' });
    await opened(ws);
    await waitFor(() => messages.includes('{"type":"ready"}'));
  });

  it('tells only the right user, and only after the notification is committed', async () => {
    const a = await privateUser('a');
    const b = await privateUser('b');
    const ca = connect(a.cookie);
    const cb = connect(b.cookie);
    await Promise.all([opened(ca.ws), opened(cb.ws)]);
    await waitFor(() => ca.messages.length >= 1 && cb.messages.length >= 1);
    const before = { a: ca.messages.length, b: cb.messages.length };

    // Inside a transaction nothing is announced yet ...
    const c = await pool.connect();
    try {
      await c.query('BEGIN');
      await insertNotification(a.id, c);
      await quiet();
      expect(ca.messages.length).toBe(before.a);
      await c.query('COMMIT'); // ... the hint goes out at commit.
    } finally { c.release(); }
    await waitFor(() => ca.messages.length > before.a);
    expect(ca.messages.at(-1)).toBe('{"type":"notifications.changed"}');
    await quiet();
    expect(cb.messages.length).toBe(before.b); // someone else's notification is not announced to them
  });

  it('says nothing when the transaction is rolled back', async () => {
    const a = await privateUser('c');
    const ca = connect(a.cookie);
    await opened(ca.ws);
    await waitFor(() => ca.messages.length >= 1);
    const n = ca.messages.length;
    const c = await pool.connect();
    try {
      await c.query('BEGIN');
      await insertNotification(a.id, c);
      await c.query('ROLLBACK');
    } finally { c.release(); }
    await quiet(600);
    expect(ca.messages.length).toBe(n);
  });

  it('closes the socket once the login behind it ends', async () => {
    const a = await privateUser('d');
    const { ws } = connect(a.cookie);
    await opened(ws);
    const closed = new Promise<number>((res) => ws.once('close', (code) => res(code)));
    await fetch(`http://127.0.0.1:${port}/api/v1/auth/logout`, { method: 'POST', headers: { cookie: a.cookie } });
    expect(await closed).toBe(4401);
  });

  it('ignores anything the client sends', async () => {
    const a = await privateUser('e');
    const { ws, messages } = connect(a.cookie);
    await opened(ws);
    await waitFor(() => messages.length >= 1);
    ws.send('{"type":"subscribe","userId":"someone-else"}');
    await quiet();
    expect(messages).toEqual(['{"type":"ready"}']);
  });
});
