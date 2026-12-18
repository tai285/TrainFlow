import { randomUUID } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import { MongoClient } from 'mongodb';
import type { App } from 'supertest/types.js';
import { createTestApp, loginAs } from './helpers.js';

type Agent = Awaited<ReturnType<typeof loginAs>>;
type Doc = { _id: string; at: Date; actorId: null; actorName: string; action: string; entity: string; entityId: string; summary: string };

const RUN = randomUUID().slice(0, 8);
const BASE = process.env.MONGO_URL ?? 'mongodb://localhost:27017/trainflow';
// Its own database, so these tests never touch (or read) the real feed.
const TEST_URL = BASE.replace(/\/[^/?]*(\?|$)/, `/trainflow_test_${RUN}$1`);
const ENTITY = `Probe${RUN}`;

describe('Activity feed (e2e, real Postgres auth + MongoDB)', () => {
  let app: INestApplication<App>;
  let admin: Agent, manager: Agent, ops: Agent, finance: Agent, trainer: Agent;
  const mongo = new MongoClient(TEST_URL, { serverSelectionTimeoutMS: 3000 });
  const t0 = Date.UTC(2026, 0, 1);
  const doc = (i: number, over: Partial<Doc> = {}): Doc => ({
    _id: `00000000-0000-4000-8000-${String(i).padStart(12, '0')}`,
    at: new Date(t0 + i * 1000), actorId: null, actorName: 'Alice Admin',
    action: 'UPDATE', entity: ENTITY, entityId: `rec-${i}`, summary: `Alice Admin updated ${i}`, ...over,
  });

  beforeAll(async () => {
    process.env.MONGO_URL = TEST_URL;
    await mongo.connect();
    // Five entries for one entity, plus one for another, and two that share the same timestamp to exercise the tie-break.
    await mongo.db().collection<Doc>('activity').insertMany([
      doc(1), doc(2), doc(3), doc(4), doc(5),
      doc(6, { entity: `Other${RUN}`, entityId: 'x-1' }),
      doc(7, { at: new Date(t0 + 5000), entityId: 'rec-tie' }), // same time as doc 5
    ]);
    app = await createTestApp();
    [admin, manager, ops, finance, trainer] = await Promise.all((['admin', 'manager', 'ops', 'finance', 'trainer'] as const).map((r) => loginAs(app, r)));
  });
  afterAll(async () => {
    await app.close();
    await mongo.db().dropDatabase();
    await mongo.close();
  });

  const feed = (agent: Agent, q: Record<string, unknown> = {}) => agent.get('/api/v1/activity').query({ entity: ENTITY, ...q });

  it('rejects anonymous callers', async () => {
    const request = (await import('supertest')).default;
    expect((await request(app.getHttpServer()).get('/api/v1/activity')).status).toBe(401);
  });

  it('is limited to roles with activity:read', async () => {
    expect((await feed(admin)).status).toBe(200);
    expect((await feed(manager)).status).toBe(200);
    for (const a of [ops, finance, trainer]) {
      const r = await feed(a);
      expect(r.status).toBe(403);
      expect(r.body.success).toBe(false);
    }
  });

  it('returns the newest entries first and only the public fields', async () => {
    const r = await feed(admin);
    expect(r.status).toBe(200);
    const items = r.body.data.items as { id: string; at: string; entityId: string }[];
    expect(items.map((i) => i.entityId)).toEqual(['rec-tie', 'rec-5', 'rec-4', 'rec-3', 'rec-2', 'rec-1']);
    expect(Object.keys(items[0]!).sort()).toEqual(['action', 'actorName', 'at', 'entity', 'entityId', 'id', 'summary']);
    expect(r.body.data.nextCursor).toBeNull();
  });

  it('pages with a cursor without skipping or repeating entries, including ties on time', async () => {
    const seen: string[] = [];
    let cursor: string | null = null;
    let pages = 0;
    do {
      const r = await feed(admin, { limit: 2, ...(cursor ? { before: cursor } : {}) });
      expect(r.status).toBe(200);
      seen.push(...(r.body.data.items as { entityId: string }[]).map((i) => i.entityId));
      cursor = r.body.data.nextCursor;
      pages++;
    } while (cursor && pages < 10);
    expect(pages).toBe(3);
    expect(seen).toEqual(['rec-tie', 'rec-5', 'rec-4', 'rec-3', 'rec-2', 'rec-1']);
  });

  it('filters by entity and by one record', async () => {
    const other = await admin.get('/api/v1/activity').query({ entity: `Other${RUN}` });
    expect((other.body.data.items as unknown[]).length).toBe(1);
    const one = await feed(admin, { entityId: 'rec-3' });
    expect((one.body.data.items as { entityId: string }[]).map((i) => i.entityId)).toEqual(['rec-3']);
  });

  it('rejects malformed input', async () => {
    for (const q of [{ limit: 0 }, { limit: 101 }, { before: 'nonsense' }, { entity: 'a b' }, { entity: "x'; DROP" }, { unexpected: '1' }]) {
      const r = await feed(admin, q);
      expect(r.status, JSON.stringify(q)).toBe(400);
    }
  });

  it('treats a Mongo-operator-looking filter as plain text, not as a query', async () => {
    const r = await admin.get('/api/v1/activity?entity[$ne]=x');
    expect(r.status).toBe(400);
    const r2 = await admin.get('/api/v1/activity').query({ entityId: '{"$ne":null}' });
    expect(r2.status).toBe(200);
    expect(r2.body.data.items).toEqual([]);
  });

  it('answers 503 (not 500) when MongoDB is not configured, and the rest of the API still works', async () => {
    const saved = process.env.MONGO_URL;
    delete process.env.MONGO_URL;
    try {
      const r = await admin.get('/api/v1/activity');
      expect(r.status).toBe(503);
      expect(r.body.error.code).toBe('ACTIVITY_UNAVAILABLE');
      expect((await admin.get('/api/v1/health')).status).toBe(200);
    } finally {
      process.env.MONGO_URL = saved;
    }
  });

  it('answers 503 when MongoDB is configured but unreachable', async () => {
    const saved = process.env.MONGO_URL;
    process.env.MONGO_URL = 'mongodb://127.0.0.1:1/unreachable';
    const fresh = await createTestApp(); // a new app, so it has not already connected
    try {
      const a = await loginAs(fresh, 'admin');
      const r = await a.get('/api/v1/activity');
      expect(r.status).toBe(503);
      expect(r.body.error.code).toBe('ACTIVITY_UNAVAILABLE');
    } finally {
      process.env.MONGO_URL = saved;
      await fresh.close();
    }
  });
});
