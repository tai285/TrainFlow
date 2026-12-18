import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { PrismaService } from '../src/database/prisma.service.js';
import { createTestApp, loginAs } from './helpers.js';

type Agent = Awaited<ReturnType<typeof loginAs>>;

// Every record made by this run carries a unique tag, so cleanup is exact.
// Unique per test file (timestamp + randomness): two files starting in the same millisecond must not share a tag.
const RUN = (Date.now().toString(36) + Math.random().toString(36).slice(2, 6)).toUpperCase();
const TAG = `E2E ${RUN}`;
let counter = 0;
const next = () => ++counter;

// Sessions live in the far future, one 3-day slot per call, so trainers never clash by accident.
const SLOT_BASE = Date.UTC(2040, 0, 1) + (Date.now() % 400) * 3 * 86_400_000 * 3;
const slot = (n = next(), hours = 8, lengthHours = 8) => {
  const start = new Date(SLOT_BASE + n * 3 * 86_400_000 + hours * 3_600_000);
  return { startsAt: start.toISOString(), endsAt: new Date(start.getTime() + lengthHours * 3_600_000).toISOString() };
};

describe('Operations domain (e2e, real database)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  let ops: Agent;
  let admin: Agent;
  let manager: Agent;
  let finance: Agent;
  let trainer: Agent;
  let categoryId: string;
  let companyId: string;

  // ----- fixtures (all created through the real API) -----
  const mkCourse = async (over: Record<string, unknown> = {}) => {
    const res = await ops.post('/api/v1/courses').send({
      code: `E2${RUN}${next()}`, name: `${TAG} course ${counter}`, categoryId, durationDays: 2,
      feeSen: 150_000, minParticipants: 1, maxParticipants: 25, ...over,
    });
    expect(res.status).toBe(201);
    return res.body.data as { id: string };
  };
  const mkTrainer = async (over: Record<string, unknown> = {}) => {
    const res = await ops.post('/api/v1/trainers').send({
      fullName: `${TAG} trainer ${next()}`, email: `trainer${counter}.${RUN}@e2e.test`, expertise: ['Excel'], dailyRateSen: 100_000, ...over,
    });
    expect(res.status).toBe(201);
    return res.body.data as { id: string };
  };
  const mkParticipants = async (n: number, forCompany = companyId) => {
    const ids: string[] = [];
    for (let i = 0; i < n; i++) {
      const res = await ops.post('/api/v1/participants').send({
        companyId: forCompany, fullName: `${TAG} person ${next()}`, email: `p${counter}.${RUN}@e2e.test`,
      });
      expect(res.status).toBe(201);
      ids.push(res.body.data.id);
    }
    return ids;
  };
  const mkSession = async (courseId: string, over: Record<string, unknown> = {}) => {
    const res = await ops.post('/api/v1/sessions').send({
      courseId, ...slot(), venue: 'KL Training Room', capacity: 5, ...over,
    });
    expect(res.status).toBe(201);
    return res.body.data as { id: string };
  };
  const openSession = async (courseId: string, over: Record<string, unknown> = {}) => {
    const s = await mkSession(courseId, over);
    expect((await ops.post(`/api/v1/sessions/${s.id}/status`).send({ status: 'OPEN' })).status).toBe(200);
    return s;
  };
  const enrol = (sessionId: string, participantIds: string[], waitlistIfFull = false) =>
    ops.post('/api/v1/enrolments').send({ sessionId, participantIds, waitlistIfFull });

  beforeAll(async () => {
    app = await createTestApp();
    prisma = app.get(PrismaService);
    [ops, admin, manager, finance, trainer] = await Promise.all([
      loginAs(app, 'ops'), loginAs(app, 'admin'), loginAs(app, 'manager'), loginAs(app, 'finance'), loginAs(app, 'trainer'),
    ]);
    const cat = await ops.post('/api/v1/course-categories').send({ name: `${TAG} category` });
    categoryId = cat.body.data.id;
    const comp = await ops.post('/api/v1/companies').send({ name: `${TAG} Client Sdn Bhd` });
    companyId = comp.body.data.id;
  });

  afterAll(async () => {
    const courseIds = (await prisma.course.findMany({ where: { code: { startsWith: `E2${RUN}` } }, select: { id: true } })).map((c) => c.id);
    await prisma.enrolment.deleteMany({ where: { session: { courseId: { in: courseIds } } } });
    await prisma.trainingSession.deleteMany({ where: { courseId: { in: courseIds } } });
    await prisma.course.deleteMany({ where: { id: { in: courseIds } } });
    await prisma.courseCategory.deleteMany({ where: { name: { startsWith: TAG } } });
    await prisma.participant.deleteMany({ where: { fullName: { startsWith: TAG } } });
    await prisma.trainer.deleteMany({ where: { fullName: { startsWith: TAG } } });
    await prisma.company.deleteMany({ where: { name: { startsWith: TAG } } });
    await app.close();
  });

  // ======================================================================
  describe('courses', () => {
    it('creates a course with a CRS reference and stores money as integer sen', async () => {
      const res = await ops.post('/api/v1/courses').send({
        code: `e2${RUN}x`, name: `${TAG} Excel Advanced`, categoryId, durationDays: 2, feeSen: 150_000, maxParticipants: 20,
      });
      expect(res.status).toBe(201);
      expect(res.body.data.reference).toMatch(/^CRS-\d{6,}$/);
      expect(res.body.data.code).toBe(`E2${RUN}X`); // normalised to uppercase
      expect(res.body.data.feeSen).toBe(150_000);
    });

    it.each([
      ['fractional fee (money must be integer sen)', { feeSen: 1500.5 }],
      ['negative fee', { feeSen: -1 }],
      ['zero duration', { durationDays: 0 }],
      ['bad code', { code: 'no spaces allowed!' }],
    ])('rejects %s (400)', async (_l, over) => {
      const res = await ops.post('/api/v1/courses').send({
        code: `E2${RUN}${next()}`, name: `${TAG} bad`, categoryId, durationDays: 2, feeSen: 1000, maxParticipants: 10, ...over,
      });
      expect(res.status).toBe(400);
    });

    it('rejects max < min participants (409) and duplicate codes (409)', async () => {
      const bad = await ops.post('/api/v1/courses').send({
        code: `E2${RUN}${next()}`, name: `${TAG} limits`, categoryId, durationDays: 1, feeSen: 0, minParticipants: 10, maxParticipants: 5,
      });
      expect(bad.status).toBe(409);
      expect(bad.body.error.code).toBe('INVALID_PARTICIPANT_LIMITS');

      const c = await mkCourse();
      const dup = await ops.post('/api/v1/courses').send({
        code: (await prisma.course.findUniqueOrThrow({ where: { id: c.id } })).code.toLowerCase(),
        name: `${TAG} dup`, categoryId, durationDays: 1, feeSen: 0, maxParticipants: 5,
      });
      expect(dup.status).toBe(409);
      expect(dup.body.error.code).toBe('COURSE_CODE_TAKEN');
    });

    it('archives a course: no edits, no new sessions; restore reverses it', async () => {
      const c = await mkCourse();
      expect((await ops.post(`/api/v1/courses/${c.id}/archive`)).status).toBe(200);
      expect((await ops.patch(`/api/v1/courses/${c.id}`).send({ name: `${TAG} renamed` })).status).toBe(409);
      const s = await ops.post('/api/v1/sessions').send({ courseId: c.id, ...slot(), venue: 'X', capacity: 5 });
      expect(s.status).toBe(409);
      expect(s.body.error.code).toBe('COURSE_ARCHIVED');
      expect((await ops.post(`/api/v1/courses/${c.id}/restore`)).body.data.status).toBe('ACTIVE');
    });

    it('lists with search, category filter and paging', async () => {
      await mkCourse({ name: `${TAG} searchable alpha` });
      const res = await ops.get('/api/v1/courses').query({ search: `${TAG} searchable`, categoryId });
      expect(res.status).toBe(200);
      expect(res.body.data.meta.total).toBe(1);
      expect((await ops.get('/api/v1/courses').query({ pageSize: 500 })).status).toBe(400);
    });

    it('permissions: finance and trainer cannot read courses; manager reads only', async () => {
      expect((await trainer.get('/api/v1/courses')).status).toBe(403);
      expect((await finance.get('/api/v1/courses')).status).toBe(403);
      expect((await manager.get('/api/v1/courses')).status).toBe(200);
      expect((await manager.post('/api/v1/course-categories').send({ name: `${TAG} nope` })).status).toBe(403);
    });
  });

  // ======================================================================
  describe('participants', () => {
    it('creates a participant with a PAR reference, lowercased email', async () => {
      const res = await ops.post('/api/v1/participants').send({
        companyId, fullName: `${TAG} Siti Aminah`, email: `Siti.${RUN}@E2E.test`, jobTitle: 'Analyst',
      });
      expect(res.status).toBe(201);
      expect(res.body.data.reference).toMatch(/^PAR-\d{6,}$/);
      expect(res.body.data.email).toBe(`siti.${RUN.toLowerCase()}@e2e.test`);
    });

    it('rejects a duplicate email case-insensitively (409)', async () => {
      const email = `dup.${RUN}@e2e.test`;
      await ops.post('/api/v1/participants').send({ companyId, fullName: `${TAG} first`, email });
      const res = await ops.post('/api/v1/participants').send({ companyId, fullName: `${TAG} second`, email: email.toUpperCase() });
      expect(res.status).toBe(409);
      expect(res.body.error.code).toBe('PARTICIPANT_EMAIL_TAKEN');
    });

    it('detects possible duplicates by email and by normalised name, without merging', async () => {
      const email = `cand.${RUN}@e2e.test`;
      await ops.post('/api/v1/participants').send({ companyId, fullName: `${TAG} Ahmad Bin Ali`, email });
      const byEmail = await ops.post('/api/v1/participants/check-duplicates').send({ companyId, fullName: 'Someone Else', email });
      expect(byEmail.body.data.matches.map((m: { reason: string }) => m.reason)).toContain('SAME_EMAIL');
      const byName = await ops.post('/api/v1/participants/check-duplicates').send({ companyId, fullName: `  ${TAG.toLowerCase()}   AHMAD  bin ali ` });
      expect(byName.body.data.matches.map((m: { reason: string }) => m.reason)).toContain('SAME_NAME_IN_COMPANY');
      const none = await ops.post('/api/v1/participants/check-duplicates').send({ companyId, fullName: 'Totally New Person' });
      expect(none.body.data.hasDuplicates).toBe(false);
    });

    it('archived company cannot receive new participants (409)', async () => {
      const comp = await ops.post('/api/v1/companies').send({ name: `${TAG} archived co` });
      await ops.post(`/api/v1/companies/${comp.body.data.id}/archive`);
      const res = await ops.post('/api/v1/participants').send({ companyId: comp.body.data.id, fullName: `${TAG} late` });
      expect(res.status).toBe(409);
      expect(res.body.error.code).toBe('COMPANY_ARCHIVED');
    });

    it('shows enrolment history on the profile, and trainer cannot read personal data (403)', async () => {
      const [pid] = await mkParticipants(1);
      const s = await openSession((await mkCourse()).id);
      await enrol(s.id, [pid]);
      const res = await ops.get(`/api/v1/participants/${pid}`);
      expect(res.body.data.enrolments).toHaveLength(1);
      expect(res.body.data.enrolments[0].status).toBe('CONFIRMED');
      expect((await trainer.get(`/api/v1/participants/${pid}`)).status).toBe(403);
      expect((await finance.get('/api/v1/participants')).status).toBe(403);
    });
  });

  // ======================================================================
  describe('trainers', () => {
    it('creates a trainer with a TRN reference; duplicate email is rejected', async () => {
      const t = await mkTrainer();
      const row = await prisma.trainer.findUniqueOrThrow({ where: { id: t.id } });
      expect(row.reference).toMatch(/^TRN-\d{6,}$/);
      const dup = await ops.post('/api/v1/trainers').send({ fullName: `${TAG} dup`, email: row.email.toUpperCase() });
      expect(dup.status).toBe(409);
    });

    it('records leave periods and refuses leave over an assigned session', async () => {
      const t = await mkTrainer();
      const s = await mkSession((await mkCourse()).id, { trainerIds: [t.id] });
      const session = await prisma.trainingSession.findUniqueOrThrow({ where: { id: s.id } });
      const day = session.startsAt.toISOString().slice(0, 10);
      const clash = await ops.post(`/api/v1/trainers/${t.id}/unavailability`).send({ startsOn: day, endsOn: day });
      expect(clash.status).toBe(409);
      expect(clash.body.error.code).toBe('TRAINER_HAS_SESSIONS');
      const ok = await ops.post(`/api/v1/trainers/${t.id}/unavailability`).send({ startsOn: '2039-01-01', endsOn: '2039-01-05', reason: 'Leave' });
      expect(ok.status).toBe(201);
      expect((await ops.post(`/api/v1/trainers/${t.id}/unavailability`).send({ startsOn: '2039-02-05', endsOn: '2039-02-01' })).status).toBe(400);
    });

    it('lists only free trainers for a time window', async () => {
      const busy = await mkTrainer();
      const free = await mkTrainer();
      const win = slot();
      await mkSession((await mkCourse()).id, { ...win, trainerIds: [busy.id] });
      const res = await ops.get('/api/v1/trainers/available').query(win);
      const ids = res.body.data.map((t: { id: string }) => t.id);
      expect(ids).toContain(free.id);
      expect(ids).not.toContain(busy.id);
    });
  });

  // ======================================================================
  describe('sessions', () => {
    it('creates a session with an SES reference; capacity defaults to the course maximum', async () => {
      const c = await mkCourse({ maxParticipants: 12 });
      const res = await ops.post('/api/v1/sessions').send({ courseId: c.id, ...slot(), venue: 'Penang Hub' });
      expect(res.status).toBe(201);
      expect(res.body.data.reference).toMatch(/^SES-\d{6,}$/);
      expect(res.body.data.capacity).toBe(12);
      expect(res.body.data.status).toBe('DRAFT');
      expect(res.body.data.seatsLeft).toBe(12);
    });

    it.each([
      ['end before start', (w: { startsAt: string; endsAt: string }) => ({ startsAt: w.endsAt, endsAt: w.startsAt, venue: 'x' })],
      ['in-person without venue', () => ({})],
      ['online without link', () => ({ deliveryMode: 'ONLINE', venue: null })],
      ['capacity above course max', () => ({ venue: 'x', capacity: 999 })],
    ])('rejects %s (400)', async (_l, build) => {
      const c = await mkCourse({ maxParticipants: 20 });
      const w = slot();
      const res = await ops.post('/api/v1/sessions').send({ courseId: c.id, ...w, ...build(w) });
      expect(res.status).toBe(400);
    });

    it('follows the status state machine', async () => {
      const s = await mkSession((await mkCourse()).id);
      const set = (status: string) => ops.post(`/api/v1/sessions/${s.id}/status`).send({ status });
      expect((await set('COMPLETED')).status).toBe(409); // DRAFT -> COMPLETED not allowed
      expect((await set('OPEN')).status).toBe(200);
      expect((await set('COMPLETED')).body.error.code).toBe('SESSION_NOT_STARTED'); // future session
      expect((await set('CANCELLED')).status).toBe(200);
      const again = await set('OPEN'); // cancelled is final
      expect(again.status).toBe(409);
      expect(again.body.error.code).toBe('INVALID_STATUS_TRANSITION');
    });

    it('completes a past session and marks confirmed enrolments COMPLETED', async () => {
      const [pid] = await mkParticipants(1);
      const past = { startsAt: '2020-03-02T01:00:00Z', endsAt: '2020-03-03T09:00:00Z' };
      const s = await openSession((await mkCourse()).id, past);
      await enrol(s.id, [pid]);
      const done = await ops.post(`/api/v1/sessions/${s.id}/status`).send({ status: 'COMPLETED' });
      expect(done.status).toBe(200);
      expect(done.body.data.enrolments[0].status).toBe('COMPLETED');
      expect((await ops.patch(`/api/v1/sessions/${s.id}`).send({ capacity: 3 })).status).toBe(409);
    });

    it('cancelling a session releases every enrolment with a reason', async () => {
      const ids = await mkParticipants(3);
      const s = await openSession((await mkCourse()).id, { capacity: 2 });
      await enrol(s.id, ids, true); // 2 confirmed + 1 waitlisted
      await ops.post(`/api/v1/sessions/${s.id}/status`).send({ status: 'CANCELLED' });
      const rows = await prisma.enrolment.findMany({ where: { sessionId: s.id } });
      expect(rows).toHaveLength(3);
      expect(rows.every((r) => r.status === 'CANCELLED' && r.cancelReason === 'Session cancelled' && r.cancelledAt)).toBe(true);
    });

    it('never lets capacity fall below the seats already taken (409)', async () => {
      const ids = await mkParticipants(3);
      const s = await openSession((await mkCourse()).id, { capacity: 5 });
      await enrol(s.id, ids);
      const res = await ops.patch(`/api/v1/sessions/${s.id}`).send({ capacity: 2 });
      expect(res.status).toBe(409);
      expect(res.body.error.code).toBe('CAPACITY_BELOW_ENROLMENTS');
      expect((await ops.patch(`/api/v1/sessions/${s.id}`).send({ capacity: 3 })).status).toBe(200);
    });

    it('lists by status/date range with seat counts', async () => {
      const [a, b] = await mkParticipants(2);
      const w = slot();
      const s = await openSession((await mkCourse()).id, { ...w, capacity: 4 });
      await enrol(s.id, [a, b]);
      const res = await ops.get('/api/v1/sessions').query({ status: 'OPEN', from: w.startsAt, to: w.endsAt });
      const row = res.body.data.items.find((i: { id: string }) => i.id === s.id);
      expect(row).toMatchObject({ seatsTaken: 2, seatsLeft: 2, isFull: false, capacity: 4 });
    });
  });

  // ======================================================================
  describe('trainer scheduling conflicts', () => {
    it('rejects an overlapping assignment (409) but allows back-to-back sessions', async () => {
      const t = await mkTrainer();
      const course = await mkCourse();
      const n = next();
      const w = slot(n, 8, 8); // 08:00-16:00 UTC
      await mkSession(course.id, { ...w, trainerIds: [t.id] });

      const overlap = await ops.post('/api/v1/sessions').send({
        courseId: course.id, ...slot(n, 12, 4), venue: 'X', capacity: 5, trainerIds: [t.id],
      });
      expect(overlap.status).toBe(409);
      expect(overlap.body.error.code).toBe('TRAINER_CONFLICT');

      const backToBack = await ops.post('/api/v1/sessions').send({
        courseId: course.id, startsAt: w.endsAt, endsAt: new Date(new Date(w.endsAt).getTime() + 3_600_000).toISOString(),
        venue: 'X', capacity: 5, trainerIds: [t.id],
      });
      expect(backToBack.status).toBe(201);
    });

    it('rejects a trainer on leave and an inactive trainer', async () => {
      const t = await mkTrainer();
      const w = slot();
      const day = w.startsAt.slice(0, 10);
      await ops.post(`/api/v1/trainers/${t.id}/unavailability`).send({ startsOn: day, endsOn: day, reason: 'Leave' });
      const s = await mkSession((await mkCourse()).id, w);
      const res = await ops.post(`/api/v1/sessions/${s.id}/trainers`).send({ trainerId: t.id });
      expect(res.status).toBe(409);
      expect(res.body.error.code).toBe('TRAINER_CONFLICT');

      const inactive = await mkTrainer();
      await ops.patch(`/api/v1/trainers/${inactive.id}`).send({ status: 'INACTIVE' });
      const r2 = await ops.post(`/api/v1/sessions/${s.id}/trainers`).send({ trainerId: inactive.id });
      expect(r2.body.error.code).toBe('TRAINER_INACTIVE');
    });

    it('re-checks trainers when a session is rescheduled', async () => {
      const t = await mkTrainer();
      const course = await mkCourse();
      const a = await mkSession(course.id, { ...slot(), trainerIds: [t.id] });
      const b = await mkSession(course.id, { ...slot(), trainerIds: [t.id] });
      const busy = await prisma.trainingSession.findUniqueOrThrow({ where: { id: a.id } });
      const res = await ops.patch(`/api/v1/sessions/${b.id}`).send({
        startsAt: busy.startsAt.toISOString(), endsAt: busy.endsAt.toISOString(),
      });
      expect(res.status).toBe(409);
      expect(res.body.error.code).toBe('TRAINER_CONFLICT');
    });

    it('lets only ONE of two simultaneous overlapping assignments win', async () => {
      const t = await mkTrainer();
      const course = await mkCourse();
      const w = slot();
      const [a, b] = await Promise.all([mkSession(course.id, w), mkSession(course.id, w)]);
      const results = await Promise.all([a, b].map((s) => ops.post(`/api/v1/sessions/${s.id}/trainers`).send({ trainerId: t.id })));
      expect(results.map((r) => r.status).sort()).toEqual([201, 409]);
      expect(await prisma.trainerAssignment.count({ where: { trainerId: t.id } })).toBe(1);
    });

    it("a trainer sees only their own sessions (and gets 404 for others')", async () => {
      const demo = await prisma.trainer.findFirstOrThrow({ where: { email: 'trainer@trainflow.test' } });
      const course = await mkCourse();
      const mine = await mkSession(course.id, { trainerIds: [demo.id] });
      const other = await mkSession(course.id, { trainerIds: [(await mkTrainer()).id] });
      const list = await trainer.get('/api/v1/sessions').query({ pageSize: 100 });
      const ids = list.body.data.items.map((i: { id: string }) => i.id);
      expect(ids).toContain(mine.id);
      expect(ids).not.toContain(other.id);
      expect((await trainer.get(`/api/v1/sessions/${other.id}`)).status).toBe(404);
      expect((await trainer.get(`/api/v1/sessions/${mine.id}`)).status).toBe(200);
      expect((await trainer.post('/api/v1/sessions').send({})).status).toBe(403);
    });
  });

  // ======================================================================
  describe('enrolments', () => {
    it('confirms participants and reports seats left', async () => {
      const ids = await mkParticipants(3);
      const s = await openSession((await mkCourse()).id, { capacity: 5 });
      const res = await enrol(s.id, ids);
      expect(res.status).toBe(201);
      expect(res.body.data.confirmed).toHaveLength(3);
      expect(res.body.data.seatsLeft).toBe(2);
      expect(res.body.data.confirmed[0].reference).toMatch(/^ENR-\d{6,}$/);
    });

    it('only OPEN sessions accept enrolments (409)', async () => {
      const [pid] = await mkParticipants(1);
      const draft = await mkSession((await mkCourse()).id);
      const res = await enrol(draft.id, [pid]);
      expect(res.status).toBe(409);
      expect(res.body.error.code).toBe('SESSION_NOT_OPEN');
    });

    it('rejects a duplicate enrolment (409) but allows re-enrolling after cancelling', async () => {
      const [pid] = await mkParticipants(1);
      const s = await openSession((await mkCourse()).id);
      const first = await enrol(s.id, [pid]);
      const dup = await enrol(s.id, [pid]);
      expect(dup.status).toBe(409);
      expect(dup.body.error.code).toBe('DUPLICATE_ENROLMENT');
      await ops.post(`/api/v1/enrolments/${first.body.data.confirmed[0].id}/cancel`).send({ reason: 'Changed plans' });
      expect((await enrol(s.id, [pid])).status).toBe(201);
    });

    it('blocks 5 simultaneous requests for the same participant: exactly one wins', async () => {
      const [pid] = await mkParticipants(1);
      const s = await openSession((await mkCourse()).id);
      const results = await Promise.all(Array.from({ length: 5 }, () => enrol(s.id, [pid])));
      expect(results.map((r) => r.status).sort()).toEqual([201, 409, 409, 409, 409]);
      expect(await prisma.enrolment.count({ where: { sessionId: s.id, participantId: pid, status: { not: 'CANCELLED' } } })).toBe(1);
    });

    it('CANNOT OVERBOOK: 10 simultaneous single enrolments into 3 seats -> exactly 3 succeed', async () => {
      const ids = await mkParticipants(10);
      const s = await openSession((await mkCourse()).id, { capacity: 3 });
      const results = await Promise.all(ids.map((id) => enrol(s.id, [id])));
      const ok = results.filter((r) => r.status === 201);
      const full = results.filter((r) => r.status === 409);
      expect(ok).toHaveLength(3);
      expect(full).toHaveLength(7);
      expect(full.every((r) => r.body.error.code === 'SESSION_FULL')).toBe(true);
      expect(await prisma.enrolment.count({ where: { sessionId: s.id, status: 'CONFIRMED' } })).toBe(3);
    });

    it('rejects a batch larger than the free seats unless waitlisting is requested', async () => {
      const ids = await mkParticipants(4);
      const s = await openSession((await mkCourse()).id, { capacity: 3 });
      const rejected = await enrol(s.id, ids);
      expect(rejected.status).toBe(409);
      expect(rejected.body.error.details).toMatchObject({ seatsLeft: 3, requested: 4 });
      expect(await prisma.enrolment.count({ where: { sessionId: s.id } })).toBe(0); // all-or-nothing

      const ok = await enrol(s.id, ids, true);
      expect(ok.body.data.confirmed).toHaveLength(3);
      expect(ok.body.data.waitlisted).toHaveLength(1);
    });

    it('cancel records who/when/why and names the next waitlisted person; promotion is manual', async () => {
      const ids = await mkParticipants(3);
      const s = await openSession((await mkCourse()).id, { capacity: 2 });
      const res = await enrol(s.id, ids, true); // 2 confirmed, 1 waitlisted
      const waitlisted = res.body.data.waitlisted[0];

      // Promoting while full fails.
      expect((await ops.post(`/api/v1/enrolments/${waitlisted.id}/promote`)).body.error.code).toBe('SESSION_FULL');

      expect((await ops.post(`/api/v1/enrolments/${res.body.data.confirmed[0].id}/cancel`).send({ reason: 'x' })).status).toBe(400); // reason too short
      const cancel = await ops.post(`/api/v1/enrolments/${res.body.data.confirmed[0].id}/cancel`).send({ reason: 'Participant resigned' });
      expect(cancel.status).toBe(200);
      expect(cancel.body.data.enrolment).toMatchObject({ status: 'CANCELLED', cancelReason: 'Participant resigned' });
      expect(cancel.body.data.enrolment.cancelledAt).toBeTruthy();
      expect(cancel.body.data.nextWaitlisted.id).toBe(waitlisted.id);

      // Not auto-confirmed:
      expect((await prisma.enrolment.findUniqueOrThrow({ where: { id: waitlisted.id } })).status).toBe('WAITLISTED');

      const promoted = await ops.post(`/api/v1/enrolments/${waitlisted.id}/promote`);
      expect(promoted.status).toBe(200);
      expect(promoted.body.data.status).toBe('CONFIRMED');
      expect((await ops.post(`/api/v1/enrolments/${waitlisted.id}/promote`)).body.error.code).toBe('NOT_WAITLISTED');
      expect((await ops.post(`/api/v1/enrolments/${res.body.data.confirmed[0].id}/cancel`).send({ reason: 'again' })).body.error.code).toBe('ALREADY_CANCELLED');
    });

    it('promotion cannot overbook when two seats race for one free place', async () => {
      const ids = await mkParticipants(4);
      const s = await openSession((await mkCourse()).id, { capacity: 2 });
      const res = await enrol(s.id, ids, true); // 2 confirmed, 2 waitlisted
      await ops.post(`/api/v1/enrolments/${res.body.data.confirmed[0].id}/cancel`).send({ reason: 'Free one seat' });
      const results = await Promise.all(res.body.data.waitlisted.map((w: { id: string }) => ops.post(`/api/v1/enrolments/${w.id}/promote`)));
      expect(results.map((r) => r.status).sort()).toEqual([200, 409]);
      expect(await prisma.enrolment.count({ where: { sessionId: s.id, status: 'CONFIRMED' } })).toBe(2);
    });

    it('archived company: participants cannot be enrolled (409)', async () => {
      const comp = await ops.post('/api/v1/companies').send({ name: `${TAG} soon archived` });
      const [pid] = await mkParticipants(1, comp.body.data.id);
      await ops.post(`/api/v1/companies/${comp.body.data.id}/archive`);
      const s = await openSession((await mkCourse()).id);
      const res = await enrol(s.id, [pid]);
      expect(res.status).toBe(409);
      expect(res.body.error.code).toBe('COMPANY_ARCHIVED');
    });

    it('in-house sessions only accept that company\'s participants (409)', async () => {
      const other = await ops.post('/api/v1/companies').send({ name: `${TAG} other co` });
      const [outsider] = await mkParticipants(1, other.body.data.id);
      const [insider] = await mkParticipants(1);
      const s = await openSession((await mkCourse()).id, { companyId });
      expect((await enrol(s.id, [outsider])).body.error.code).toBe('WRONG_COMPANY');
      expect((await enrol(s.id, [insider])).status).toBe(201);
    });

    it('rejects unknown participants (404) and inactive participants (409)', async () => {
      const s = await openSession((await mkCourse()).id);
      expect((await enrol(s.id, ['00000000-0000-4000-8000-000000000000'])).status).toBe(404);
      const [pid] = await mkParticipants(1);
      await ops.patch(`/api/v1/participants/${pid}`).send({ status: 'INACTIVE' });
      expect((await enrol(s.id, [pid])).body.error.code).toBe('PARTICIPANT_INACTIVE');
    });

    it('the database itself refuses a second active enrolment, even bypassing the API', async () => {
      const [pid] = await mkParticipants(1);
      const s = await openSession((await mkCourse()).id);
      await enrol(s.id, [pid]);
      await expect(
        prisma.enrolment.create({ data: { reference: 'ENR-999999', sessionId: s.id, participantId: pid, status: 'CONFIRMED' } }),
      ).rejects.toThrow();
    });

    it('permissions: trainer and finance cannot enrol or list enrolments; manager can only read', async () => {
      const [pid] = await mkParticipants(1);
      const s = await openSession((await mkCourse()).id);
      for (const a of [trainer, finance]) {
        expect((await a.get('/api/v1/enrolments')).status).toBe(403);
        expect((await a.post('/api/v1/enrolments').send({ sessionId: s.id, participantIds: [pid] })).status).toBe(403);
      }
      expect((await manager.get('/api/v1/enrolments')).status).toBe(200);
      expect((await manager.post('/api/v1/enrolments').send({ sessionId: s.id, participantIds: [pid] })).status).toBe(403);
      expect((await admin.post('/api/v1/enrolments').send({ sessionId: s.id, participantIds: [pid] })).status).toBe(201);
    });

    it('lists enrolments filtered by session and status, with paging', async () => {
      const ids = await mkParticipants(3);
      const s = await openSession((await mkCourse()).id, { capacity: 2 });
      await enrol(s.id, ids, true);
      const res = await ops.get('/api/v1/enrolments').query({ sessionId: s.id, status: 'WAITLISTED' });
      expect(res.body.data.meta.total).toBe(1);
      const all = await ops.get('/api/v1/enrolments').query({ sessionId: s.id, pageSize: 2 });
      expect(all.body.data.meta).toMatchObject({ total: 3, totalPages: 2 });
    });

    it('requires authentication', async () => {
      expect((await request(app.getHttpServer()).get('/api/v1/enrolments')).status).toBe(401);
    });
  });
});
