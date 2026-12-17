import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { CompaniesService } from '../src/companies/companies.service.js';
import { PrismaService } from '../src/database/prisma.service.js';
import { createTestApp, loginAs } from './helpers.js';

type Agent = Awaited<ReturnType<typeof loginAs>>;

// Every company made by this run carries a unique tag so cleanup is exact.
// Unique per test file (timestamp + randomness): two files starting in the same millisecond must not share a tag.
const RUN = (Date.now().toString(36) + Math.random().toString(36).slice(2, 6)).toUpperCase();
const NAME = (s: string) => `E2E ${RUN} ${s}`;
let seq = 0;
const REG = () => `E2E${RUN}-${++seq}`;

describe('Companies (e2e, real database)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  let ops: Agent;
  let manager: Agent;
  let finance: Agent;
  let trainer: Agent;
  let admin: Agent;

  const create = (body: Record<string, unknown>, agent = ops) =>
    agent.post('/api/v1/companies').send(body);

  beforeAll(async () => {
    app = await createTestApp();
    prisma = app.get(PrismaService);
    [ops, manager, finance, trainer, admin] = await Promise.all([
      loginAs(app, 'ops'),
      loginAs(app, 'manager'),
      loginAs(app, 'finance'),
      loginAs(app, 'trainer'),
      loginAs(app, 'admin'),
    ]);
  });

  afterAll(async () => {
    // Test data only. Audit rows are append-only by design and stay behind.
    await prisma.company.deleteMany({ where: { name: { startsWith: `E2E ${RUN}` } } });
    await app.close();
  });

  describe('permissions', () => {
    it('blocks unauthenticated requests (401)', async () => {
      expect((await request(app.getHttpServer()).get('/api/v1/companies')).status).toBe(401);
    });

    it('trainer cannot read companies (403)', async () => {
      expect((await trainer.get('/api/v1/companies')).status).toBe(403);
    });

    it('finance and manager can read but not write (403)', async () => {
      for (const agent of [finance, manager]) {
        expect((await agent.get('/api/v1/companies')).status).toBe(200);
        expect((await create({ name: NAME('forbidden') }, agent)).status).toBe(403);
      }
    });

    it('operations and admin can create (201)', async () => {
      expect((await create({ name: NAME('by ops') })).status).toBe(201);
      expect((await create({ name: NAME('by admin') }, admin)).status).toBe(201);
    });
  });

  describe('create + validation', () => {
    it('creates an ACTIVE company with a COM-xxxxxx reference', async () => {
      const res = await create({ name: NAME('basic'), industry: 'IT', email: 'hr@abc.test', phone: '03-12345678' });
      expect(res.status).toBe(201);
      expect(res.body.data).toMatchObject({ name: NAME('basic'), status: 'ACTIVE', industry: 'IT' });
      expect(res.body.data.reference).toMatch(/^COM-\d{6,}$/);
    });

    it('stores blank optional fields as null', async () => {
      const res = await create({ name: NAME('blank'), email: '', phone: '', registrationNo: '' });
      expect(res.status).toBe(201);
      expect(res.body.data).toMatchObject({ email: null, phone: null, registrationNo: null });
    });

    it.each([
      ['name too short', { name: 'A' }],
      ['invalid email', { name: NAME('x'), email: 'not-an-email' }],
      ['invalid phone', { name: NAME('x'), phone: 'call me' }],
    ])('rejects %s (400)', async (_l, body) => {
      const res = await create(body);
      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe('VALIDATION_ERROR');
    });

    it('gives 10 simultaneous creates 10 DIFFERENT references (sequence, ADR-004)', async () => {
      const results = await Promise.all(
        Array.from({ length: 10 }, (_, i) => create({ name: NAME(`race ${i}`) })),
      );
      expect(results.every((r) => r.status === 201)).toBe(true);
      const refs = results.map((r) => r.body.data.reference as string);
      expect(new Set(refs).size).toBe(10);
    });
  });

  describe('registration number uniqueness', () => {
    it('rejects a duplicate, case- and space-insensitively (409)', async () => {
      const reg = REG();
      expect((await create({ name: NAME('dup A'), registrationNo: reg })).status).toBe(201);
      const dup = await create({ name: NAME('dup B'), registrationNo: ` ${reg.toLowerCase()} ` });
      expect(dup.status).toBe(409);
      expect(dup.body.error.code).toBe('REGISTRATION_NO_TAKEN');
    });

    it('allows many companies without a registration number', async () => {
      const a = await create({ name: NAME('no reg 1') });
      const b = await create({ name: NAME('no reg 2') });
      expect([a.status, b.status]).toEqual([201, 201]);
    });

    it('lets exactly ONE of 6 simultaneous requests win the same number', async () => {
      const reg = REG();
      const results = await Promise.all(
        Array.from({ length: 6 }, (_, i) => create({ name: NAME(`same reg ${i}`), registrationNo: reg })),
      );
      const statuses = results.map((r) => r.status).sort();
      expect(statuses).toEqual([201, 409, 409, 409, 409, 409]);
    });

    it('rejects updating to a number another company uses (409)', async () => {
      const reg = REG();
      await create({ name: NAME('owner'), registrationNo: reg });
      const other = await create({ name: NAME('other') });
      const res = await ops.patch(`/api/v1/companies/${other.body.data.id}`).send({ registrationNo: reg });
      expect(res.status).toBe(409);
    });
  });

  describe('update + audit trail', () => {
    it('updates fields, and rejects an empty body (400)', async () => {
      const { body } = await create({ name: NAME('to update') });
      const id = body.data.id;
      const ok = await ops.patch(`/api/v1/companies/${id}`).send({ name: NAME('updated'), industry: 'Finance' });
      expect(ok.status).toBe(200);
      expect(ok.body.data).toMatchObject({ name: NAME('updated'), industry: 'Finance' });
      expect((await ops.patch(`/api/v1/companies/${id}`).send({})).status).toBe(400);
    });

    it('records who changed what, with before and after values, newest first', async () => {
      const { body } = await create({ name: NAME('audited') });
      const id = body.data.id;
      await ops.patch(`/api/v1/companies/${id}`).send({ industry: 'Retail' });
      await ops.post(`/api/v1/companies/${id}/archive`);

      const res = await manager.get(`/api/v1/companies/${id}/history`);
      expect(res.status).toBe(200);
      const actions = res.body.data.map((h: { action: string }) => h.action);
      expect(actions).toEqual(['ARCHIVE', 'UPDATE', 'CREATE']);

      const update = res.body.data.find((h: { action: string }) => h.action === 'UPDATE');
      expect(update.before.industry).toBeNull();
      expect(update.after.industry).toBe('Retail');
      expect(update.user.fullName).toBe('Omar Operations');
    });

    it('cannot rewrite or delete audit history, even directly in the database', async () => {
      const { body } = await create({ name: NAME('tamper') });
      const row = await prisma.auditLog.findFirstOrThrow({ where: { entityId: body.data.id } });
      await expect(
        prisma.auditLog.update({ where: { id: row.id }, data: { action: 'FAKE' } }),
      ).rejects.toThrow(/append-only/);
      await expect(prisma.auditLog.delete({ where: { id: row.id } })).rejects.toThrow(/append-only/);
    });
  });

  describe('archive / restore (never hard delete)', () => {
    it('archives, blocks edits, then restores', async () => {
      const { body } = await create({ name: NAME('lifecycle') });
      const id = body.data.id;

      const archived = await ops.post(`/api/v1/companies/${id}/archive`);
      expect(archived.status).toBe(200);
      expect(archived.body.data.status).toBe('ARCHIVED');
      expect(archived.body.data.archivedAt).not.toBeNull();

      const edit = await ops.patch(`/api/v1/companies/${id}`).send({ name: NAME('nope') });
      expect(edit.status).toBe(409);
      expect(edit.body.error.code).toBe('COMPANY_ARCHIVED');

      expect((await ops.post(`/api/v1/companies/${id}/archive`)).status).toBe(409);

      const restored = await ops.post(`/api/v1/companies/${id}/restore`);
      expect(restored.body.data).toMatchObject({ status: 'ACTIVE', archivedAt: null });
    });

    it('an archived company fails assertActive(), used later to block new enrolments', async () => {
      const { body } = await create({ name: NAME('no enrol') });
      const service = app.get(CompaniesService);
      await expect(service.assertActive(body.data.id)).resolves.toBeUndefined();
      await ops.post(`/api/v1/companies/${body.data.id}/archive`);
      await expect(service.assertActive(body.data.id)).rejects.toMatchObject({ status: 409 });
    });

    it('offers no delete endpoint at all', async () => {
      const { body } = await create({ name: NAME('undeletable') });
      expect((await admin.delete(`/api/v1/companies/${body.data.id}`)).status).toBe(404);
    });

    it('the database itself rejects an inconsistent archive state', async () => {
      const { body } = await create({ name: NAME('db rule') });
      await expect(
        prisma.company.update({ where: { id: body.data.id }, data: { status: 'ARCHIVED' } }),
      ).rejects.toThrow();
    });
  });

  describe('contacts', () => {
    it('makes the first contact primary and keeps exactly one primary', async () => {
      const { body } = await create({ name: NAME('contacts') });
      const id = body.data.id;
      const first = await ops.post(`/api/v1/companies/${id}/contacts`).send({ name: 'Ahmad', email: 'ahmad@abc.test' });
      expect(first.status).toBe(201);
      expect(first.body.data.isPrimary).toBe(true);

      const second = await ops.post(`/api/v1/companies/${id}/contacts`).send({ name: 'Siti', isPrimary: true });
      expect(second.body.data.isPrimary).toBe(true);

      const detail = await ops.get(`/api/v1/companies/${id}`);
      const primaries = detail.body.data.contacts.filter((c: { isPrimary: boolean }) => c.isPrimary);
      expect(primaries).toHaveLength(1);
      expect(primaries[0].name).toBe('Siti');
      expect(detail.body.data.contacts).toHaveLength(2);
    });

    it('updates and removes a contact', async () => {
      const { body } = await create({ name: NAME('contact edit') });
      const id = body.data.id;
      const c = await ops.post(`/api/v1/companies/${id}/contacts`).send({ name: 'Lee' });
      const cid = c.body.data.id;
      const upd = await ops.patch(`/api/v1/companies/${id}/contacts/${cid}`).send({ jobTitle: 'HR Manager' });
      expect(upd.body.data.jobTitle).toBe('HR Manager');
      expect((await ops.delete(`/api/v1/companies/${id}/contacts/${cid}`)).status).toBe(200);
      expect((await ops.delete(`/api/v1/companies/${id}/contacts/${cid}`)).status).toBe(404);
    });

    it("cannot touch another company's contact (404)", async () => {
      const a = await create({ name: NAME('owner A') });
      const b = await create({ name: NAME('owner B') });
      const c = await ops.post(`/api/v1/companies/${a.body.data.id}/contacts`).send({ name: 'Zed' });
      const res = await ops.patch(`/api/v1/companies/${b.body.data.id}/contacts/${c.body.data.id}`).send({ name: 'Hack' });
      expect(res.status).toBe(404);
    });

    it('rejects contact changes on an archived company (409)', async () => {
      const { body } = await create({ name: NAME('archived contacts') });
      await ops.post(`/api/v1/companies/${body.data.id}/archive`);
      const res = await ops.post(`/api/v1/companies/${body.data.id}/contacts`).send({ name: 'Late' });
      expect(res.status).toBe(409);
    });
  });

  describe('list: search, filter, sort, pagination', () => {
    beforeAll(async () => {
      for (const n of ['alpha', 'bravo', 'charlie']) await create({ name: NAME(`list ${n}`) });
      const arch = await create({ name: NAME('list archived') });
      await ops.post(`/api/v1/companies/${arch.body.data.id}/archive`);
    });

    it('searches by name (case-insensitive) and returns paging metadata', async () => {
      const res = await ops.get('/api/v1/companies').query({ search: `e2e ${RUN} list`, pageSize: 2 });
      expect(res.status).toBe(200);
      expect(res.body.data.items).toHaveLength(2);
      expect(res.body.data.meta).toMatchObject({ page: 1, pageSize: 2, total: 4, totalPages: 2 });
    });

    it('filters by status', async () => {
      const res = await ops.get('/api/v1/companies').query({ search: `e2e ${RUN} list`, status: 'ARCHIVED' });
      expect(res.body.data.meta.total).toBe(1);
      expect(res.body.data.items[0].status).toBe('ARCHIVED');
    });

    it('sorts by name', async () => {
      const res = await ops
        .get('/api/v1/companies')
        .query({ search: `e2e ${RUN} list`, status: 'ACTIVE', sort: 'name', order: 'asc' });
      const names = res.body.data.items.map((c: { name: string }) => c.name);
      expect(names).toEqual([...names].sort());
    });

    it('finds a company by its reference or registration number', async () => {
      const reg = REG();
      const { body } = await create({ name: NAME('findable'), registrationNo: reg });
      const byRef = await ops.get('/api/v1/companies').query({ search: body.data.reference });
      expect(byRef.body.data.items.map((c: { id: string }) => c.id)).toContain(body.data.id);
      const byReg = await ops.get('/api/v1/companies').query({ search: reg });
      expect(byReg.body.data.meta.total).toBe(1);
    });

    it('rejects bad paging or sort input (400)', async () => {
      expect((await ops.get('/api/v1/companies').query({ pageSize: 101 })).status).toBe(400);
      expect((await ops.get('/api/v1/companies').query({ sort: 'passwordHash' })).status).toBe(400);
    });
  });

  describe('lookup errors', () => {
    it('returns 404 for an unknown company and 400 for a malformed id', async () => {
      const missing = await ops.get('/api/v1/companies/00000000-0000-4000-8000-000000000000');
      expect(missing.status).toBe(404);
      expect(missing.body.error.code).toBe('COMPANY_NOT_FOUND');
      expect((await ops.get('/api/v1/companies/not-a-uuid')).status).toBe(400);
    });
  });
});
