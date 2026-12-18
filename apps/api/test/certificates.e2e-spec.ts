import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { PrismaService } from '../src/database/prisma.service.js';
import { createTestApp, loginAs } from './helpers.js';

type Agent = Awaited<ReturnType<typeof loginAs>>;

const RUN = (Date.now().toString(36) + Math.random().toString(36).slice(2, 6)).toUpperCase();
const TAG = `E2E ${RUN}`;
const SLOT_BASE = Date.UTC(2046, 0, 1) + (Date.now() % 300) * 3 * 86_400_000 * 3;
let counter = 0;
const slot = () => {
  const start = new Date(SLOT_BASE + ++counter * 3 * 86_400_000 + 8 * 3_600_000);
  return { startsAt: start.toISOString(), endsAt: new Date(start.getTime() + 8 * 3_600_000).toISOString() };
};

describe('Certificates (e2e, real database)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  let ops: Agent;
  let manager: Agent;
  let finance: Agent;
  let companyId: string;
  let courseId: string;

  // A completed session with 4 people: present, late, absent, unmarked.
  const mkCompleted = async () => {
    const s = await ops.post('/api/v1/sessions').send({ courseId, ...slot(), venue: 'Room A', capacity: 10 });
    const sessionId = s.body.data.id as string;
    const st = (status: string) => ops.post(`/api/v1/sessions/${sessionId}/status`).send({ status });
    await st('OPEN');
    const ids: string[] = [];
    for (let i = 0; i < 4; i++) {
      ids.push((await ops.post('/api/v1/participants').send({ companyId, fullName: `${TAG} person ${++counter}` })).body.data.id);
    }
    const enr = await ops.post('/api/v1/enrolments').send({ sessionId, participantIds: ids });
    const e = (enr.body.data.confirmed as { id: string }[]).map((x) => x.id);
    await st('IN_PROGRESS');
    await ops.put(`/api/v1/sessions/${sessionId}/attendance`).send({
      records: [
        { enrolmentId: e[0], status: 'PRESENT' }, { enrolmentId: e[1], status: 'LATE' }, { enrolmentId: e[2], status: 'ABSENT' },
      ],
    });
    await prisma.trainingSession.update({ where: { id: sessionId }, data: { startsAt: new Date(Date.now() - 86_400_000) } });
    return { sessionId, st };
  };

  beforeAll(async () => {
    app = await createTestApp();
    prisma = app.get(PrismaService);
    [ops, manager, finance] = await Promise.all([loginAs(app, 'ops'), loginAs(app, 'manager'), loginAs(app, 'finance')]);
    const cat = await ops.post('/api/v1/course-categories').send({ name: `${TAG} category` });
    const course = await ops.post('/api/v1/courses').send({
      code: `E2${RUN}C`, name: `${TAG} course`, categoryId: cat.body.data.id, durationDays: 1, feeSen: 100_000, maxParticipants: 30,
    });
    courseId = course.body.data.id;
    companyId = (await ops.post('/api/v1/companies').send({ name: `${TAG} Client Sdn Bhd` })).body.data.id;
  });

  afterAll(async () => {
    const sessionIds = (await prisma.trainingSession.findMany({ where: { courseId }, select: { id: true } })).map((s) => s.id);
    await prisma.certificate.deleteMany({ where: { sessionId: { in: sessionIds } } });
    await prisma.attendance.deleteMany({ where: { sessionId: { in: sessionIds } } });
    await prisma.enrolment.deleteMany({ where: { sessionId: { in: sessionIds } } });
    await prisma.trainingSession.deleteMany({ where: { id: { in: sessionIds } } });
    await prisma.course.deleteMany({ where: { code: { startsWith: `E2${RUN}` } } });
    await prisma.courseCategory.deleteMany({ where: { name: { startsWith: TAG } } });
    await prisma.participant.deleteMany({ where: { fullName: { startsWith: TAG } } });
    await prisma.company.deleteMany({ where: { name: { startsWith: TAG } } });
    await app.close();
  });

  it('only attendees of a completed session get certificates, and re-running issues nothing twice', async () => {
    const { sessionId, st } = await mkCompleted();
    const early = await ops.post(`/api/v1/sessions/${sessionId}/certificates`);
    expect(early.status).toBe(409);
    expect(early.body.error.code).toBe('SESSION_NOT_COMPLETED');

    expect((await st('COMPLETED')).status).toBe(200);
    const res = await ops.post(`/api/v1/sessions/${sessionId}/certificates`);
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({ issued: 2, alreadyIssued: 0, notEligible: 2 });
    expect(res.body.data.certificates[0].reference).toMatch(/^CER-\d{6,}$/);

    const again = await ops.post(`/api/v1/sessions/${sessionId}/certificates`);
    expect(again.body.data).toMatchObject({ issued: 0, alreadyIssued: 2 });
    expect(await prisma.certificate.count({ where: { sessionId } })).toBe(2);
  });

  it('parallel issue requests never create duplicates', async () => {
    const { sessionId, st } = await mkCompleted();
    await st('COMPLETED');
    const all = await Promise.all([1, 2, 3, 4].map(() => ops.post(`/api/v1/sessions/${sessionId}/certificates`)));
    expect(all.every((r) => r.status === 200)).toBe(true);
    expect(all.reduce((n, r) => n + (r.body.data.issued as number), 0)).toBe(2);
    expect(await prisma.certificate.count({ where: { sessionId } })).toBe(2);
  });

  it('enforces permissions: finance 403, manager may read but not issue', async () => {
    const { sessionId, st } = await mkCompleted();
    await st('COMPLETED');
    expect((await finance.post(`/api/v1/sessions/${sessionId}/certificates`)).status).toBe(403);
    expect((await manager.post(`/api/v1/sessions/${sessionId}/certificates`)).status).toBe(403);
    expect((await finance.get('/api/v1/certificates')).status).toBe(403);
    expect((await manager.get('/api/v1/certificates')).status).toBe(200);
    expect((await request(app.getHttpServer()).get('/api/v1/certificates')).status).toBe(401);
  });

  it('keeps the original wording after the participant is renamed, and serves a real PDF', async () => {
    const { sessionId, st } = await mkCompleted();
    await st('COMPLETED');
    const issued = await ops.post(`/api/v1/sessions/${sessionId}/certificates`);
    const cert = issued.body.data.certificates[0] as { id: string; participantName: string };
    const enr = await prisma.certificate.findUniqueOrThrow({ where: { id: cert.id }, include: { enrolment: true } });
    await prisma.participant.update({ where: { id: enr.enrolment.participantId }, data: { fullName: `${TAG} renamed` } });
    expect((await ops.get(`/api/v1/certificates/${cert.id}`)).body.data.participantName).toBe(cert.participantName);

    const pdf = await ops.get(`/api/v1/certificates/${cert.id}/pdf`).buffer(true).parse((res, cb) => {
      const parts: Buffer[] = [];
      res.on('data', (d: Buffer) => parts.push(d));
      res.on('end', () => cb(null, Buffer.concat(parts)));
    });
    expect(pdf.status).toBe(200);
    expect(pdf.headers['content-type']).toContain('application/pdf');
    expect((pdf.body as Buffer).subarray(0, 5).toString()).toBe('%PDF-');
  });

  it('public verification works without login, shows no company, and reflects revocation', async () => {
    const { sessionId, st } = await mkCompleted();
    await st('COMPLETED');
    const cert = (await ops.post(`/api/v1/sessions/${sessionId}/certificates`)).body.data.certificates[0] as { id: string; verificationCode: string };
    const anon = request(app.getHttpServer());

    const ok = await anon.get(`/api/v1/verify/${cert.verificationCode}`);
    expect(ok.status).toBe(200);
    expect(ok.body.data.valid).toBe(true);
    expect(JSON.stringify(ok.body)).not.toContain('Client Sdn Bhd');

    expect((await anon.get('/api/v1/verify/AAAAAAAAAAAA')).status).toBe(404);
    expect((await anon.get('/api/v1/verify/short')).status).toBe(400);

    expect((await ops.post(`/api/v1/certificates/${cert.id}/revoke`).send({ reason: 'x' })).status).toBe(400);
    expect((await manager.post(`/api/v1/certificates/${cert.id}/revoke`).send({ reason: 'Issued in error' })).status).toBe(403);
    expect((await ops.post(`/api/v1/certificates/${cert.id}/revoke`).send({ reason: 'Issued in error' })).status).toBe(200);
    expect((await ops.post(`/api/v1/certificates/${cert.id}/revoke`).send({ reason: 'Issued in error' })).status).toBe(409);

    const after = await anon.get(`/api/v1/verify/${cert.verificationCode}`);
    expect(after.body.data.valid).toBe(false);
    expect(after.body.data.status).toBe('REVOKED');
    expect((await ops.get(`/api/v1/certificates/${cert.id}/pdf`)).status).toBe(409);
    // Re-issuing does not resurrect a revoked certificate.
    expect((await ops.post(`/api/v1/sessions/${sessionId}/certificates`)).body.data.issued).toBe(0);
  });

  it('the database refuses a revoked certificate without a reason', async () => {
    const { sessionId, st } = await mkCompleted();
    await st('COMPLETED');
    const cert = (await ops.post(`/api/v1/sessions/${sessionId}/certificates`)).body.data.certificates[0] as { id: string };
    await expect(prisma.certificate.update({ where: { id: cert.id }, data: { status: 'REVOKED' } })).rejects.toThrow();
  });
});
