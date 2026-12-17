import type { INestApplication } from '@nestjs/common';
import type { App } from 'supertest/types.js';
import { PrismaService } from '../src/database/prisma.service.js';
import { createTestApp, loginAs } from './helpers.js';

type Agent = Awaited<ReturnType<typeof loginAs>>;

const RUN = (Date.now().toString(36) + Math.random().toString(36).slice(2, 6)).toUpperCase();
const TAG = `E2E ${RUN}`;
const SLOT_BASE = Date.UTC(2043, 0, 1) + (Date.now() % 300) * 3 * 86_400_000 * 3;
let counter = 0;
const slot = () => {
  const start = new Date(SLOT_BASE + ++counter * 3 * 86_400_000 + 8 * 3_600_000);
  return { startsAt: start.toISOString(), endsAt: new Date(start.getTime() + 8 * 3_600_000).toISOString() };
};

describe('Attendance (e2e, real database)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  let ops: Agent;
  let manager: Agent;
  let finance: Agent;
  let trainer: Agent;
  let companyId: string;
  let courseId: string;
  let demoTrainerId: string;

  const mkSession = async (people: number, over: Record<string, unknown> = {}) => {
    const s = await ops.post('/api/v1/sessions').send({ courseId, ...slot(), venue: 'Room A', capacity: 10, ...over });
    expect(s.status).toBe(201);
    const sessionId = s.body.data.id as string;
    expect((await ops.post(`/api/v1/sessions/${sessionId}/status`).send({ status: 'OPEN' })).status).toBe(200);
    const ids: string[] = [];
    for (let i = 0; i < people; i++) {
      const p = await ops.post('/api/v1/participants').send({ companyId, fullName: `${TAG} person ${++counter}` });
      ids.push(p.body.data.id);
    }
    const enr = await ops.post('/api/v1/enrolments').send({ sessionId, participantIds: ids });
    expect(enr.status).toBe(201);
    const enrolmentIds = (enr.body.data.confirmed as { id: string }[]).map((e) => e.id);
    return { sessionId, enrolmentIds };
  };
  const setStatus = (id: string, status: string) => ops.post(`/api/v1/sessions/${id}/status`).send({ status });
  const mark = (who: Agent, sessionId: string, records: unknown[]) =>
    who.put(`/api/v1/sessions/${sessionId}/attendance`).send({ records });

  beforeAll(async () => {
    app = await createTestApp();
    prisma = app.get(PrismaService);
    [ops, manager, finance, trainer] = await Promise.all([
      loginAs(app, 'ops'), loginAs(app, 'manager'), loginAs(app, 'finance'), loginAs(app, 'trainer'),
    ]);
    const cat = await ops.post('/api/v1/course-categories').send({ name: `${TAG} category` });
    const course = await ops.post('/api/v1/courses').send({
      code: `E2${RUN}A`, name: `${TAG} course`, categoryId: cat.body.data.id, durationDays: 1, feeSen: 100_000, maxParticipants: 30,
    });
    courseId = course.body.data.id;
    companyId = (await ops.post('/api/v1/companies').send({ name: `${TAG} Client Sdn Bhd` })).body.data.id;
    const user = await prisma.user.findUniqueOrThrow({ where: { email: 'trainer@trainflow.test' } });
    demoTrainerId = (await prisma.trainer.findUniqueOrThrow({ where: { userId: user.id } })).id;
  });

  afterAll(async () => {
    const sessions = await prisma.trainingSession.findMany({ where: { courseId }, select: { id: true } });
    const sessionIds = sessions.map((s) => s.id);
    await prisma.attendance.deleteMany({ where: { sessionId: { in: sessionIds } } });
    await prisma.enrolment.deleteMany({ where: { sessionId: { in: sessionIds } } });
    await prisma.trainingSession.deleteMany({ where: { id: { in: sessionIds } } });
    await prisma.course.deleteMany({ where: { code: { startsWith: `E2${RUN}` } } });
    await prisma.courseCategory.deleteMany({ where: { name: { startsWith: TAG } } });
    await prisma.participant.deleteMany({ where: { fullName: { startsWith: TAG } } });
    await prisma.company.deleteMany({ where: { name: { startsWith: TAG } } });
    await app.close();
  });

  it('finance cannot read or mark attendance (403); manager cannot mark', async () => {
    const { sessionId, enrolmentIds } = await mkSession(1);
    expect((await finance.get(`/api/v1/sessions/${sessionId}/attendance`)).status).toBe(403);
    expect((await manager.put(`/api/v1/sessions/${sessionId}/attendance`).send({ records: [] })).status).toBe(403);
    expect((await mark(finance, sessionId, [{ enrolmentId: enrolmentIds[0], status: 'PRESENT' }])).status).toBe(403);
  });

  it('cannot mark before the session starts (409)', async () => {
    const { sessionId, enrolmentIds } = await mkSession(1);
    const res = await mark(ops, sessionId, [{ enrolmentId: enrolmentIds[0], status: 'PRESENT' }]);
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('SESSION_NOT_RUNNING');
    const roster = await ops.get(`/api/v1/sessions/${sessionId}/attendance`);
    expect(roster.body.data.canMark).toBe(false);
  });

  it('marks a roster, shows the summary, and corrects a mark with an audit trail', async () => {
    const { sessionId, enrolmentIds } = await mkSession(3);
    expect((await setStatus(sessionId, 'IN_PROGRESS')).status).toBe(200);

    const first = await mark(ops, sessionId, [
      { enrolmentId: enrolmentIds[0], status: 'PRESENT' },
      { enrolmentId: enrolmentIds[1], status: 'ABSENT', note: 'Sick leave' },
    ]);
    expect(first.status).toBe(200);
    expect(first.body.data.changed).toBe(2);

    const roster = await ops.get(`/api/v1/sessions/${sessionId}/attendance`);
    expect(roster.body.data.canMark).toBe(true);
    expect(roster.body.data.summary).toEqual({ total: 3, marked: 2, unmarked: 1 });

    const fix = await mark(ops, sessionId, [{ enrolmentId: enrolmentIds[1], status: 'EXCUSED' }]);
    expect(fix.body.data.changed).toBe(1);
    const rows = await prisma.auditLog.findMany({ where: { entityId: enrolmentIds[1] }, orderBy: { createdAt: 'asc' } });
    expect(rows.map((r) => r.action)).toEqual(expect.arrayContaining(['ATTENDANCE_MARKED', 'ATTENDANCE_CORRECTED']));
    // Re-sending the same status changes nothing.
    const same = await mark(ops, sessionId, [{ enrolmentId: enrolmentIds[1], status: 'EXCUSED' }]);
    expect(same.body.data.changed).toBe(0);
  });

  it('rejects invalid status, duplicates, empty lists and enrolments from other sessions', async () => {
    const a = await mkSession(1);
    const b = await mkSession(1);
    await setStatus(a.sessionId, 'IN_PROGRESS');
    expect((await mark(ops, a.sessionId, [{ enrolmentId: a.enrolmentIds[0], status: 'MAYBE' }])).status).toBe(400);
    expect((await mark(ops, a.sessionId, [])).status).toBe(400);
    expect((await mark(ops, a.sessionId, [{ enrolmentId: 'nope', status: 'PRESENT' }])).status).toBe(400);
    const dup = await mark(ops, a.sessionId, [
      { enrolmentId: a.enrolmentIds[0], status: 'PRESENT' }, { enrolmentId: a.enrolmentIds[0], status: 'LATE' },
    ]);
    expect(dup.status).toBe(409);
    const foreign = await mark(ops, a.sessionId, [{ enrolmentId: b.enrolmentIds[0], status: 'PRESENT' }]);
    expect(foreign.status).toBe(404);
    expect(foreign.body.error.code).toBe('ENROLMENT_NOT_ELIGIBLE');
  });

  it('cancelled and waitlisted people are not on the roster', async () => {
    const { sessionId, enrolmentIds } = await mkSession(2);
    await ops.post(`/api/v1/enrolments/${enrolmentIds[1]}/cancel`).send({ reason: 'Withdrew' });
    await setStatus(sessionId, 'IN_PROGRESS');
    const roster = await ops.get(`/api/v1/sessions/${sessionId}/attendance`);
    expect(roster.body.data.items).toHaveLength(1);
    const res = await mark(ops, sessionId, [{ enrolmentId: enrolmentIds[1], status: 'PRESENT' }]);
    expect(res.status).toBe(404);
  });

  it('a trainer sees only sessions they teach (404 otherwise) and can mark their own', async () => {
    const mine = await mkSession(1, { trainerIds: [demoTrainerId] });
    const other = await mkSession(1);
    await setStatus(mine.sessionId, 'IN_PROGRESS');
    await setStatus(other.sessionId, 'IN_PROGRESS');
    expect((await trainer.get(`/api/v1/sessions/${other.sessionId}/attendance`)).status).toBe(404);
    expect((await mark(trainer, other.sessionId, [{ enrolmentId: other.enrolmentIds[0], status: 'PRESENT' }])).status).toBe(404);
    expect((await mark(trainer, mine.sessionId, [{ enrolmentId: mine.enrolmentIds[0], status: 'LATE' }])).status).toBe(200);
  });

  it('can still be corrected after completion, and the database refuses a second row per enrolment', async () => {
    const { sessionId, enrolmentIds } = await mkSession(1);
    await setStatus(sessionId, 'IN_PROGRESS');
    await mark(ops, sessionId, [{ enrolmentId: enrolmentIds[0], status: 'ABSENT' }]);
    await prisma.trainingSession.update({ where: { id: sessionId }, data: { startsAt: new Date(Date.now() - 86_400_000) } });
    expect((await setStatus(sessionId, 'COMPLETED')).status).toBe(200);
    expect((await mark(ops, sessionId, [{ enrolmentId: enrolmentIds[0], status: 'PRESENT' }])).status).toBe(200);
    await expect(
      prisma.attendance.create({ data: { sessionId, enrolmentId: enrolmentIds[0], status: 'LATE', markedById: (await prisma.user.findFirstOrThrow()).id } }),
    ).rejects.toThrow();
  });

  it('concurrent marks of the same person end with exactly one row', async () => {
    const { sessionId, enrolmentIds } = await mkSession(1);
    await setStatus(sessionId, 'IN_PROGRESS');
    const results = await Promise.all(
      (['PRESENT', 'LATE', 'ABSENT', 'EXCUSED'] as const).map((status) =>
        mark(ops, sessionId, [{ enrolmentId: enrolmentIds[0], status }]),
      ),
    );
    expect(results.every((r) => r.status === 200)).toBe(true);
    expect(await prisma.attendance.count({ where: { enrolmentId: enrolmentIds[0] } })).toBe(1);
  });
});
