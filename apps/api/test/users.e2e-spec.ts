import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { PrismaService } from '../src/database/prisma.service.js';
import { createTestApp, DEMO_PASSWORD, loginAs } from './helpers.js';

type Agent = Awaited<ReturnType<typeof loginAs>>;

const RUN = (Date.now().toString(36) + Math.random().toString(36).slice(2, 6)).toLowerCase();
const email = (n: string) => `e2e-${RUN}-${n}@example.test`;

describe('User management (e2e, real database)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  let admin: Agent, superAdmin: Agent, ops: Agent, manager: Agent, finance: Agent, trainer: Agent;
  const created: string[] = [];

  const login = (mail: string, password: string) =>
    request(app.getHttpServer()).post('/api/v1/auth/login').send({ email: mail, password });
  const mk = async (n: string, role = 'OPERATIONS', as: Agent = admin) => {
    const r = await as.post('/api/v1/users').send({ email: email(n), fullName: `E2E ${n}`, role });
    if (r.status === 201) created.push(r.body.data.id as string);
    return r;
  };

  beforeAll(async () => {
    app = await createTestApp();
    prisma = app.get(PrismaService);
    [admin, ops, manager, finance, trainer] = await Promise.all((['admin', 'ops', 'manager', 'finance', 'trainer'] as const).map((r) => loginAs(app, r)));
    const sa = request.agent(app.getHttpServer());
    const res = await sa.post('/api/v1/auth/login').send({ email: 'superadmin@trainflow.test', password: DEMO_PASSWORD });
    if (res.status !== 200) throw new Error('super admin login failed');
    superAdmin = sa as unknown as Agent;
  });

  afterAll(async () => {
    // Deactivate first so other test files stop notifying these accounts, then remove them (sessions cascade; audit rows stay by design).
    await prisma.user.updateMany({ where: { id: { in: created } }, data: { isActive: false } });
    await prisma.user.deleteMany({ where: { id: { in: created } } });
    await app.close();
  });

  it('only user managers may use the users API (backend 403)', async () => {
    for (const a of [ops, manager, finance, trainer]) {
      expect((await a.get('/api/v1/users')).status).toBe(403);
      expect((await a.post('/api/v1/users').send({ email: email('x'), fullName: 'X Person', role: 'TRAINER' })).status).toBe(403);
    }
    expect((await request(app.getHttpServer()).get('/api/v1/users')).status).toBe(401);
    expect((await admin.get('/api/v1/users')).status).toBe(200);
  });

  it('creates a user with a one-time temporary password that works for login', async () => {
    const r = await mk('Alpha');
    expect(r.status).toBe(201);
    expect(r.body.data.email).toBe(email('Alpha').toLowerCase());
    expect(r.body.data.passwordHash).toBeUndefined();
    const temp = r.body.data.temporaryPassword as string;
    expect(temp.length).toBeGreaterThanOrEqual(12);
    expect((await login(r.body.data.email, temp)).status).toBe(200);
    // The password is not retrievable afterwards.
    const again = await admin.get(`/api/v1/users/${r.body.data.id}`);
    expect(JSON.stringify(again.body)).not.toContain(temp);
  });

  it('rejects duplicate emails (case-insensitive), bad emails and unknown roles', async () => {
    const first = await mk('dup');
    expect(first.status).toBe(201);
    const dup = await admin.post('/api/v1/users').send({ email: email('DUP').toUpperCase(), fullName: 'Other Person', role: 'TRAINER' });
    expect(dup.status).toBe(409);
    expect(dup.body.error.code).toBe('EMAIL_TAKEN');
    expect((await admin.post('/api/v1/users').send({ email: 'nope', fullName: 'Abc', role: 'TRAINER' })).status).toBe(400);
    expect((await admin.post('/api/v1/users').send({ email: email('r'), fullName: 'Abc', role: 'GOD' })).status).toBe(400);
  });

  it('an administrator cannot create or touch super admins; a super admin can', async () => {
    const denied = await mk('sa-by-admin', 'SUPER_ADMIN', admin);
    expect(denied.status).toBe(403);
    const sa = await mk('sa-ok', 'SUPER_ADMIN', superAdmin);
    expect(sa.status).toBe(201);
    const id = sa.body.data.id as string;
    expect((await admin.patch(`/api/v1/users/${id}`).send({ fullName: 'Hacked Name' })).status).toBe(403);
    expect((await admin.post(`/api/v1/users/${id}/deactivate`)).status).toBe(403);
    expect((await admin.post(`/api/v1/users/${id}/reset-password`)).status).toBe(403);
    const target = await mk('promote');
    expect((await admin.patch(`/api/v1/users/${target.body.data.id}`).send({ role: 'SUPER_ADMIN' })).status).toBe(403);
  });

  it('changes name and role, and writes an audit trail without secrets', async () => {
    const u = await mk('edit');
    const id = u.body.data.id as string;
    const r = await admin.patch(`/api/v1/users/${id}`).send({ fullName: 'Renamed Person', role: 'FINANCE' });
    expect(r.status).toBe(200);
    expect(r.body.data).toMatchObject({ fullName: 'Renamed Person', role: 'FINANCE' });
    expect((await admin.patch(`/api/v1/users/${id}`).send({})).status).toBe(400);
    const logs = await prisma.auditLog.findMany({ where: { entity: 'User', entityId: id } });
    expect(logs.map((l) => l.action).sort()).toEqual(['CREATE', 'UPDATE']);
    expect(JSON.stringify(logs)).not.toMatch(/password|temporary/i);
  });

  it('deactivating signs the person out at once and blocks login; reactivating restores it', async () => {
    const u = await mk('leaver');
    const id = u.body.data.id as string;
    const mail = u.body.data.email as string;
    const agent = request.agent(app.getHttpServer());
    expect((await agent.post('/api/v1/auth/login').send({ email: mail, password: u.body.data.temporaryPassword })).status).toBe(200);
    expect((await agent.get('/api/v1/auth/me')).status).toBe(200);
    expect((await admin.post(`/api/v1/users/${id}/deactivate`)).body.data.isActive).toBe(false);
    expect((await agent.get('/api/v1/auth/me')).status).toBe(401);
    expect((await login(mail, u.body.data.temporaryPassword)).status).toBe(401);
    expect((await admin.post(`/api/v1/users/${id}/activate`)).body.data.isActive).toBe(true);
    expect((await login(mail, u.body.data.temporaryPassword)).status).toBe(200);
  });

  it('nobody can deactivate or re-role themselves', async () => {
    const me = (await admin.get('/api/v1/auth/me')).body.data.id as string;
    const a = await admin.post(`/api/v1/users/${me}/deactivate`);
    expect(a.status).toBe(409);
    expect(a.body.error.code).toBe('SELF_CHANGE');
    expect((await admin.patch(`/api/v1/users/${me}`).send({ role: 'OPERATIONS' })).status).toBe(409);
    expect((await admin.get('/api/v1/auth/me')).status).toBe(200); // still signed in and active
  });

  it('reset password: old password and old sessions stop working, new temporary one works', async () => {
    const u = await mk('reset');
    const id = u.body.data.id as string;
    const mail = u.body.data.email as string;
    const agent = request.agent(app.getHttpServer());
    await agent.post('/api/v1/auth/login').send({ email: mail, password: u.body.data.temporaryPassword });
    const r = await admin.post(`/api/v1/users/${id}/reset-password`);
    expect(r.status).toBe(200);
    expect((await agent.get('/api/v1/auth/me')).status).toBe(401);
    expect((await login(mail, u.body.data.temporaryPassword)).status).toBe(401);
    expect((await login(mail, r.body.data.temporaryPassword)).status).toBe(200);
  });

  it('a user can change their own password; other devices are signed out', async () => {
    const u = await mk('selfchange');
    const mail = u.body.data.email as string;
    const pw = u.body.data.temporaryPassword as string;
    const a = request.agent(app.getHttpServer());
    const b = request.agent(app.getHttpServer());
    await a.post('/api/v1/auth/login').send({ email: mail, password: pw });
    await b.post('/api/v1/auth/login').send({ email: mail, password: pw });
    expect((await a.post('/api/v1/auth/change-password').send({ currentPassword: 'wrong-password-123', newPassword: 'A-brand-new-passphrase-1' })).status).toBe(401);
    expect((await a.post('/api/v1/auth/change-password').send({ currentPassword: pw, newPassword: 'short' })).status).toBe(400);
    expect((await a.post('/api/v1/auth/change-password').send({ currentPassword: pw, newPassword: pw })).status).toBe(400);
    expect((await a.post('/api/v1/auth/change-password').send({ currentPassword: pw, newPassword: 'A-brand-new-passphrase-1' })).status).toBe(200);
    expect((await a.get('/api/v1/auth/me')).status).toBe(200);
    expect((await b.get('/api/v1/auth/me')).status).toBe(401);
    expect((await login(mail, pw)).status).toBe(401);
    expect((await login(mail, 'A-brand-new-passphrase-1')).status).toBe(200);
  });

  it('lists with search, role and status filters and paging', async () => {
    const r = await admin.get('/api/v1/users').query({ search: `e2e-${RUN}`, pageSize: 100 });
    expect(r.status).toBe(200);
    expect(r.body.data.items.length).toBeGreaterThanOrEqual(5);
    expect(r.body.data.items[0].passwordHash).toBeUndefined();
    const sa = await admin.get('/api/v1/users').query({ role: 'SUPER_ADMIN', status: 'active' });
    expect(sa.body.data.items.every((x: { role: string; isActive: boolean }) => x.role === 'SUPER_ADMIN' && x.isActive)).toBe(true);
    expect((await admin.get('/api/v1/users').query({ status: 'weird' })).status).toBe(400);
  });

  it('parallel creates with the same email: exactly one wins', async () => {
    const body = { email: email('race'), fullName: 'Race Person', role: 'TRAINER' };
    const res = await Promise.all(Array.from({ length: 5 }, () => admin.post('/api/v1/users').send(body)));
    for (const r of res) if (r.status === 201) created.push(r.body.data.id as string);
    expect(res.filter((r) => r.status === 201)).toHaveLength(1);
    expect(res.filter((r) => r.status === 409)).toHaveLength(4);
  });
});
