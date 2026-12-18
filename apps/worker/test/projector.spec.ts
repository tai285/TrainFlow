import { randomUUID } from 'node:crypto';
import { MongoClient } from 'mongodb';
import pg from 'pg';
import { loadConfig } from '../src/config.js';
import { ACTIVITY, ensureActivityIndexes, projectOnce, summarise, type ActivityDoc } from '../src/projector.js';

const RUN = randomUUID().slice(0, 8);
const PREFIX = `Probe${RUN}`;
let ENTITY = PREFIX; // a fresh name per test, so rows left by an earlier test are never mistaken for this test's
let n = 0;
const cfg = loadConfig();
const pool = new pg.Pool({ connectionString: cfg.databaseUrl, max: 4 });
const mongo = new MongoClient(cfg.mongoUrl ?? 'mongodb://localhost:27017', { serverSelectionTimeoutMS: 3000 });
const db = mongo.db(`trainflow_test_${RUN}`); // its own database, so the real feed is never touched
const docs = () => db.collection<ActivityDoc>(ACTIVITY).find({ entity: ENTITY }).sort({ at: 1 }).toArray();

async function addAudit(action: string, createdAt: Date, userId: string | null = null): Promise<string> {
  const id = randomUUID();
  await pool.query(
    `INSERT INTO audit_logs (id, user_id, action, entity, entity_id, created_at) VALUES ($1, $2, $3, $4, $5, $6)`,
    [id, userId, action, ENTITY, `e-${id.slice(0, 4)}`, createdAt],
  );
  return id;
}

describe('activity projector (real Postgres and MongoDB)', () => {
  beforeAll(async () => {
    await mongo.connect();
    await ensureActivityIndexes(db);
  });

  beforeEach(async () => {
    ENTITY = `${PREFIX}x${++n}`;
    await db.collection(ACTIVITY).deleteMany({});
    // Start just behind "now" so the test only reads its own rows, not the whole audit history.
    await db.collection('projection_state').replaceOne({ _id: 'activity' as never }, { _id: 'activity', at: new Date(Date.now() - 60_000) } as never, { upsert: true });
  });

  afterAll(async () => {
    await db.dropDatabase();
    await mongo.close();
    // audit_logs is append-only by design; tests lift that guard inside one transaction to remove only their own rows.
    const c = await pool.connect();
    try {
      await c.query('BEGIN');
      await c.query('ALTER TABLE audit_logs DISABLE TRIGGER audit_logs_no_change');
      await c.query('DELETE FROM audit_logs WHERE entity LIKE $1', [`${PREFIX}%`]);
      await c.query('ALTER TABLE audit_logs ENABLE TRIGGER audit_logs_no_change');
      await c.query('COMMIT');
    } finally { c.release(); }
    await pool.end();
  });

  it('copies audit rows into the feed with the actor name and a readable summary', async () => {
    const { rows } = await pool.query<{ id: string; full_name: string }>(`SELECT id, full_name FROM users WHERE is_active LIMIT 1`);
    const user = rows[0]!;
    await addAudit('CREATE', new Date(), user.id);
    await addAudit('PAYMENT_RECORDED', new Date()); // no user: shown as System
    await projectOnce(pool, db);
    const got = await docs();
    expect(got).toHaveLength(2);
    expect(got.find((d) => d.action === 'CREATE')).toMatchObject({ actorId: user.id, actorName: user.full_name, summary: `${user.full_name} created a ${ENTITY.toLowerCase()}` });
    expect(got.find((d) => d.action === 'PAYMENT_RECORDED')).toMatchObject({ actorId: null, actorName: 'System' });
  });

  it('is idempotent: running twice creates no duplicates', async () => {
    await addAudit('UPDATE', new Date());
    await projectOnce(pool, db);
    await projectOnce(pool, db);
    await projectOnce(pool, db, { overlapMs: 10 * 60_000 });
    expect(await docs()).toHaveLength(1);
  });

  it('pages through more rows than one batch', async () => {
    const t = Date.now();
    for (let i = 0; i < 5; i++) await addAudit('CREATE', new Date(t + i));
    await projectOnce(pool, db, { batch: 2 });
    expect(await docs()).toHaveLength(5);
  });

  it('picks up a row that committed late only when the overlap pass runs', async () => {
    await addAudit('CREATE', new Date());
    await projectOnce(pool, db);
    expect(await docs()).toHaveLength(1);
    // A slower transaction finished now but carries an older timestamp, so it sits behind the checkpoint.
    await addAudit('ARCHIVE', new Date(Date.now() - 5_000));
    await projectOnce(pool, db);
    expect(await docs()).toHaveLength(1);
    await projectOnce(pool, db, { overlapMs: 10 * 60_000 });
    expect(await docs()).toHaveLength(2);
  });

  it('has indexes for the ways the feed is read', async () => {
    const names = (await db.collection(ACTIVITY).indexes()).map((i) => Object.keys(i.key).join(','));
    expect(names).toEqual(expect.arrayContaining(['at,_id', 'entity,entityId,at,_id', 'entity,at,_id', 'actorId,at']));
  });
});

describe('summarise', () => {
  it('turns common actions into plain sentences', () => {
    expect(summarise('Alice', 'CREATE', 'Company')).toBe('Alice created a company');
    expect(summarise('Alice', 'ISSUE', 'Invoice')).toBe('Alice issued an invoice');
    expect(summarise('Alice', 'ARCHIVE', 'CompanyContact')).toBe('Alice archived a company contact');
    expect(summarise('Farid', 'PAYMENT_RECORDED', 'Invoice')).toBe('Farid recorded a payment');
    expect(summarise('Mei', 'STATUS_CHANGE', 'TrainingSession')).toBe('Mei changed the status of a training session');
    expect(summarise('Alice', 'CONFIGURE', 'ApprovalConfig')).toBe('Alice changed the approval config');
  });
  it('falls back to the action name for actions it does not know', () => {
    expect(summarise('Omar', 'SOMETHING_NEW', 'Company')).toBe('Omar something new company');
  });
});

describe('loadConfig (MongoDB)', () => {
  const base = { DATABASE_URL: 'postgresql://u:p@h/d', REDIS_URL: 'redis://h' };
  it('treats MONGO_URL as optional', () => {
    expect(loadConfig(base).mongoUrl).toBeUndefined();
  });
  it('accepts mongodb URLs and rejects others without echoing them', () => {
    expect(loadConfig({ ...base, MONGO_URL: 'mongodb://h:27017/x' }).mongoUrl).toBe('mongodb://h:27017/x');
    expect(() => loadConfig({ ...base, MONGO_URL: 'http://u:topsecret@h' })).toThrow(/MONGO_URL/);
    try { loadConfig({ ...base, MONGO_URL: 'http://u:topsecret@h' }); } catch (e) { expect((e as Error).message).not.toContain('topsecret'); }
  });
});
