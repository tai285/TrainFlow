import { resolve } from 'node:path';
import { config as loadDotenv } from 'dotenv';
import pg from 'pg';
import { createRedis, loadConfig } from './config.js';
import { LogTransport } from './email.js';
import { relayOnce, requeueStale } from './outbox.js';
import { createQueue, createWorker, enqueuer } from './queue.js';

loadDotenv({ path: resolve(import.meta.dirname, '../../../.env'), quiet: true });

const cfg = loadConfig();
const pool = new pg.Pool({ connectionString: cfg.databaseUrl, max: 5 });
const queueRedis = createRedis(cfg.redisUrl);
const workerRedis = createRedis(cfg.redisUrl);
const queue = createQueue(cfg.queueName, queueRedis);
const worker = createWorker(cfg.queueName, workerRedis, { pool, transport: new LogTransport(pool), publicWebUrl: cfg.publicWebUrl });
const enqueue = enqueuer(queue);

let stopping = false;
const log = (msg: string) => console.log(`${new Date().toISOString()} worker ${msg}`);

async function loop(every: number, name: string, fn: () => Promise<number>) {
  while (!stopping) {
    try {
      const n = await fn();
      if (n > 0) log(`${name}: ${n}`);
    } catch (e) {
      log(`${name} failed: ${(e as Error).message}`); // keep going; the next pass retries
    }
    await new Promise((r) => setTimeout(r, every));
  }
}

log(`started (queue "${cfg.queueName}")`);
const loops = [
  loop(2000, 'relayed', () => relayOnce(pool, enqueue)),
  loop(60_000, 'requeued stale', () => requeueStale(pool, 300)),
];

async function shutdown() {
  if (stopping) return;
  stopping = true;
  log('stopping');
  await worker.close(); // lets running jobs finish
  await Promise.allSettled(loops);
  await queue.close();
  queueRedis.disconnect();
  workerRedis.disconnect();
  await pool.end();
  process.exit(0);
}
process.on('SIGINT', () => void shutdown());
process.on('SIGTERM', () => void shutdown());
