import { randomUUID } from 'node:crypto';
import type { Queue, Worker } from 'bullmq';
import pg from 'pg';
import { LogTransport, type Mail, type MailTransport } from '../src/email.js';
import { createRedis, loadConfig } from '../src/config.js';
import { relayOnce, requeueStale } from '../src/outbox.js';
import { buildMail } from '../src/processor.js';
import { createQueue, createWorker, enqueuer, type RetryPolicy } from '../src/queue.js';
import type { EmailJobData } from '../src/processor.js';

const RUN = randomUUID().slice(0, 8);
const TAG = `worker-${RUN}`;
const cfg = loadConfig();
const pool = new pg.Pool({ connectionString: cfg.databaseUrl, max: 8 });
const redis: ReturnType<typeof createRedis>[] = [];
const connect = () => { const r = createRedis(cfg.redisUrl); redis.push(r); return r; };

// Tests use their own event type, so a real worker running on the same database can never pick their events up (and they never pick its).
const TYPE = `email.test.${RUN}`;
const opts = (batch?: number) => ({ types: [TYPE], ...(batch ? { batch } : {}) });
const payload = (n: string, over: Record<string, unknown> = {}) => ({ to: `${TAG}-${n}@example.test`, subject: `Hello ${TAG} ${n}`, body: 'Body text', link: '/requests/abc', ...over });
async function addEvent(p: unknown): Promise<string> {
  const id = randomUUID();
  await pool.query(`INSERT INTO outbox_events (id, type, payload) VALUES ($1, $3, $2::jsonb)`, [id, JSON.stringify(p), TYPE]);
  return id;
}
const status = async (id: string) => (await pool.query(`SELECT status, attempts, last_error FROM outbox_events WHERE id = $1`, [id])).rows[0] as { status: string; attempts: number; last_error: string | null };
const mails = async (id: string) => (await pool.query(`SELECT * FROM email_log WHERE outbox_event_id = $1`, [id])).rows;
async function until<T>(fn: () => Promise<T | null | false>, ms = 12_000): Promise<T> {
  const end = Date.now() + ms;
  for (;;) {
    const v = await fn();
    if (v) return v;
    if (Date.now() > end) throw new Error('timed out waiting');
    await new Promise((r) => setTimeout(r, 100));
  }
}

describe('worker (real Postgres and Redis)', () => {
  const queues: Queue<EmailJobData>[] = [];
  const workers: Worker<EmailJobData>[] = [];
  const names: string[] = [];
  const mkQueue = (suffix: string) => {
    const name = `outbox-test-${RUN}-${suffix}`; // never shares a queue with a real worker
    const q = createQueue(name, connect());
    queues.push(q);
    names.push(name);
    return { name, q };
  };
  const startWorker = (name: string, transport: MailTransport) => {
    const w = createWorker(name, connect(), { pool, transport, publicWebUrl: 'https://trainflow.example' }, 2);
    workers.push(w);
    return w;
  };

  afterEach(() => pool.query(`UPDATE outbox_events SET status = 'PROCESSED' WHERE status IN ('PENDING','DISPATCHED') AND payload->>'to' LIKE $1`, [`${TAG}%`]));

  afterAll(async () => {
    await Promise.all(workers.map((w) => w.close()));
    for (const q of queues) { await q.obliterate({ force: true }).catch(() => undefined); await q.close(); }
    // email_log is append-only by design; tests lift that guard inside one transaction to remove their own rows.
    const c = await pool.connect();
    try {
      await c.query('BEGIN');
      await c.query('ALTER TABLE email_log DISABLE TRIGGER email_log_immutable_trg');
      await c.query(`DELETE FROM email_log WHERE to_address LIKE $1`, [`${TAG}%`]);
      await c.query('ALTER TABLE email_log ENABLE TRIGGER email_log_immutable_trg');
      await c.query(`DELETE FROM outbox_events WHERE payload->>'to' LIKE $1 OR type = $2`, [`${TAG}%`, TYPE]);
      await c.query('COMMIT');
    } finally { c.release(); }
    for (const r of redis) r.disconnect();
    await pool.end();
  });

  it('delivers an event end to end exactly once, and a second relay pass does nothing', async () => {
    const { name, q } = mkQueue('e2e');
    startWorker(name, new LogTransport(pool));
    const id = await addEvent(payload('a'));
    const enqueue = enqueuer(q);
    expect(await relayOnce(pool, enqueue, opts())).toBeGreaterThanOrEqual(1);
    await until(async () => (await status(id)).status === 'PROCESSED');
    const rows = await mails(id);
    expect(rows).toHaveLength(1);
    expect(rows[0].to_address).toBe(`${TAG}-a@example.test`);
    expect(rows[0].body).toContain('Open: https://trainflow.example/requests/abc');
    expect(await relayOnce(pool, enqueue, opts())).toBe(0);
    expect(await mails(id)).toHaveLength(1);
  });

  it('concurrent relays never hand out the same event twice (SKIP LOCKED)', async () => {
    const ids = await Promise.all(Array.from({ length: 12 }, (_, i) => addEvent(payload(`c${i}`))));
    const seen: string[] = [];
    const enqueue = async (rows: { id: string }[]) => { await new Promise((r) => setTimeout(r, 50)); seen.push(...rows.map((r) => r.id)); };
    await Promise.all(Array.from({ length: 4 }, () => relayOnce(pool, enqueue, opts(5))));
    const mine = seen.filter((s) => ids.includes(s));
    expect(new Set(mine).size).toBe(mine.length); // no duplicates
    for (const id of mine) expect((await status(id)).status).toBe('DISPATCHED');
  });

  it('a rolled-back relay leaves events PENDING for the next pass', async () => {
    const id = await addEvent(payload('rb'));
    await expect(relayOnce(pool, async () => { throw new Error('queue down'); }, opts())).rejects.toThrow('queue down');
    expect((await status(id)).status).toBe('PENDING');
  });

  it('leaves event types it does not know alone, so several systems can share one outbox', async () => {
    const id = randomUUID();
    await pool.query(`INSERT INTO outbox_events (id, type, payload) VALUES ($1, $2, $3::jsonb)`, [id, `other.${RUN}`, JSON.stringify(payload('other'))]);
    const taken: string[] = [];
    await relayOnce(pool, async (rows) => { taken.push(...rows.map((r) => r.id)); }); // default: only the types this worker owns
    expect(taken).not.toContain(id);
    expect((await status(id)).status).toBe('PENDING');
  });

  it('the same event id can never produce two emails (idempotent transport)', async () => {
    const id = await addEvent(payload('idem'));
    const t = new LogTransport(pool);
    const mail: Mail = { to: `${TAG}-idem@example.test`, subject: 'x', text: 'y' };
    await t.send(id, mail);
    await t.send(id, mail);
    expect(await mails(id)).toHaveLength(1);
  });

  it('retries a failing transport, then parks the event as FAILED with the reason and sends nothing', async () => {
    const { name, q } = mkQueue('retry');
    let calls = 0;
    startWorker(name, { name: 'broken', send: () => { calls++; throw new Error('smtp down'); } });
    const id = await addEvent(payload('f'));
    const retry: RetryPolicy = { attempts: 3, backoffMs: 50 };
    await relayOnce(pool, enqueuer(q, retry), opts());
    await until(async () => (await status(id)).status === 'FAILED');
    expect(calls).toBe(3);
    expect(await mails(id)).toHaveLength(0);
    const s = await status(id);
    expect(s.last_error).toContain('smtp down');
    expect(s.attempts).toBe(3);
  });

  it('recovers when the transport starts working again before the last attempt', async () => {
    const { name, q } = mkQueue('recover');
    const real = new LogTransport(pool);
    let calls = 0;
    startWorker(name, { name: 'flaky', send: (e, m) => (++calls < 2 ? Promise.reject(new Error('blip')) : real.send(e, m)) });
    const id = await addEvent(payload('r'));
    await relayOnce(pool, enqueuer(q, { attempts: 4, backoffMs: 50 }), opts());
    await until(async () => (await status(id)).status === 'PROCESSED');
    expect(await mails(id)).toHaveLength(1);
    expect((await status(id)).attempts).toBe(2);
  });

  it('a malformed event fails at once without retries', async () => {
    const { name, q } = mkQueue('bad');
    let calls = 0;
    startWorker(name, { name: 'counting', send: () => { calls++; return Promise.resolve(); } });
    const id = await addEvent(payload('bad', { to: `${TAG} not an address` }));
    await relayOnce(pool, enqueuer(q, { attempts: 5, backoffMs: 50 }), opts());
    await until(async () => (await status(id)).status === 'FAILED');
    expect(calls).toBe(0);
    expect((await status(id)).last_error).toContain('Invalid recipient');
  });

  it('events stuck as DISPATCHED are put back to PENDING, fresh ones are not', async () => {
    const stale = await addEvent(payload('stale'));
    const fresh = await addEvent(payload('fresh'));
    await pool.query(`UPDATE outbox_events SET status = 'DISPATCHED', updated_at = now() - interval '10 minutes' WHERE id = $1`, [stale]);
    await pool.query(`UPDATE outbox_events SET status = 'DISPATCHED', updated_at = now() WHERE id = $1`, [fresh]);
    await requeueStale(pool, 300, [TYPE]);
    expect((await status(stale)).status).toBe('PENDING');
    expect((await status(fresh)).status).toBe('DISPATCHED');
  });

  it('the sent-mail log cannot be edited or deleted (database trigger)', async () => {
    const id = await addEvent(payload('imm'));
    await new LogTransport(pool).send(id, { to: `${TAG}-imm@example.test`, subject: 's', text: 't' });
    await expect(pool.query(`UPDATE email_log SET subject = 'tampered' WHERE outbox_event_id = $1`, [id])).rejects.toThrow(/append-only/);
    await expect(pool.query(`DELETE FROM email_log WHERE outbox_event_id = $1`, [id])).rejects.toThrow(/append-only/);
  });
});

describe('buildMail', () => {
  it('builds plain text with an absolute link to the app', () => {
    const m = buildMail({ to: 'a@b.co', subject: 'Hi', body: 'There', link: '/requests/1' }, 'https://x.example/');
    expect(m.text).toBe('Hi\n\nThere\n\nOpen: https://x.example/requests/1');
  });

  it('strips line breaks from the subject (no header injection)', () => {
    const m = buildMail({ to: 'a@b.co', subject: 'Hi\r\nBcc: evil@x.co', body: '', link: null }, 'https://x.example');
    expect(m.subject).toBe('Hi Bcc: evil@x.co');
    expect(m.subject).not.toMatch(/[\r\n]/);
  });

  it.each([
    ['an address with a name and comma', { to: 'a@b.co, evil@x.co' }],
    ['an empty subject', { subject: '   ' }],
    ['a link to another site', { link: '//evil.example/x' }],
    ['an absolute link', { link: 'https://evil.example' }],
    ['a link with spaces', { link: '/a b' }],
    ['a huge body', { body: 'x'.repeat(5001) }],
    ['a non-object payload', 'oops'],
  ])('refuses %s', (_l, over) => {
    const base = { to: 'a@b.co', subject: 'Hi', body: 'x', link: '/ok' };
    const p = typeof over === 'string' ? over : { ...base, ...over };
    expect(() => buildMail(p, 'https://x.example')).toThrow();
  });
});

describe('loadConfig', () => {
  it('requires database and redis URLs and never echoes values', () => {
    expect(() => loadConfig({})).toThrow(/DATABASE_URL[\s\S]*REDIS_URL/);
    try { loadConfig({ DATABASE_URL: 'mysql://u:topsecret@h/d', REDIS_URL: 'redis://h' }); } catch (e) { expect((e as Error).message).not.toContain('topsecret'); }
  });
});
