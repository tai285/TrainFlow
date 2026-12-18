import type { INestApplication } from '@nestjs/common';
import type { App } from 'supertest/types.js';
import { PrismaService } from '../src/database/prisma.service.js';
import { createTestApp, loginAs, purgeNotificationTraces } from './helpers.js';

type Agent = Awaited<ReturnType<typeof loginAs>>;

const RUN = (Date.now().toString(36) + Math.random().toString(36).slice(2, 6)).toUpperCase();
const TAG = `E2E ${RUN}`;
let counter = 0;
const next = () => ++counter;

const CHAIN = [
  { name: 'Operations review', roleName: 'OPERATIONS' },
  { name: 'Manager approval', roleName: 'MANAGER' },
];

describe('Training requests and approvals (e2e, real database)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  let ops: Agent;
  let admin: Agent;
  let manager: Agent;
  let finance: Agent;
  let trainer: Agent;
  let companyId: string;
  let courseId: string;
  let originalChain: { name: string; roleName: string }[] = [];

  const mkRequest = async (over: Record<string, unknown> = {}) => {
    const res = await ops.post('/api/v1/training-requests').send({
      companyId, courseId, participantCount: 10, ...over,
    });
    expect(res.status).toBe(201);
    return res.body.data as { id: string; reference: string };
  };
  const mkSubmitted = async (over: Record<string, unknown> = {}) => {
    const r = await mkRequest(over);
    const res = await ops.post(`/api/v1/training-requests/${r.id}/submit`);
    expect(res.status).toBe(200);
    return r;
  };
  const decide = (who: Agent, id: string, decision: 'APPROVED' | 'REJECTED', comment?: string) =>
    who.post(`/api/v1/training-requests/${id}/decision`).send({ decision, comment });
  const getReq = async (id: string) => (await ops.get(`/api/v1/training-requests/${id}`)).body.data;

  beforeAll(async () => {
    app = await createTestApp();
    prisma = app.get(PrismaService);
    [ops, admin, manager, finance, trainer] = await Promise.all([
      loginAs(app, 'ops'), loginAs(app, 'admin'), loginAs(app, 'manager'), loginAs(app, 'finance'), loginAs(app, 'trainer'),
    ]);
    // Known approval chain for the tests; the original is restored afterwards.
    originalChain = (await admin.get('/api/v1/approval-config')).body.data.map((s: { name: string; roleName: string }) => ({
      name: s.name, roleName: s.roleName,
    }));
    expect((await admin.put('/api/v1/approval-config').send({ steps: CHAIN })).status).toBe(200);

    const cat = await ops.post('/api/v1/course-categories').send({ name: `${TAG} category` });
    const course = await ops.post('/api/v1/courses').send({
      code: `E2${RUN}R`, name: `${TAG} course`, categoryId: cat.body.data.id, durationDays: 2, feeSen: 150_000, maxParticipants: 30,
    });
    courseId = course.body.data.id;
    companyId = (await ops.post('/api/v1/companies').send({ name: `${TAG} Client Sdn Bhd` })).body.data.id;
  });

  afterAll(async () => {
    if (originalChain.length > 0) await admin.put('/api/v1/approval-config').send({ steps: originalChain });
    // Approvers get a notification for every request these tests submit; remove them with the requests.
    const mine = await prisma.trainingRequest.findMany({ where: { company: { name: { startsWith: TAG } } }, select: { id: true } });
    await purgeNotificationTraces(prisma, mine.map((m) => `/requests/${m.id}`));
    await prisma.trainingRequest.deleteMany({ where: { company: { name: { startsWith: TAG } } } }); // steps cascade
    await prisma.trainingSession.deleteMany({ where: { course: { code: { startsWith: `E2${RUN}` } } } });
    await prisma.course.deleteMany({ where: { code: { startsWith: `E2${RUN}` } } });
    await prisma.courseCategory.deleteMany({ where: { name: { startsWith: TAG } } });
    await prisma.company.deleteMany({ where: { name: { startsWith: TAG } } });
    await app.close();
  });

  describe('permissions', () => {
    it('finance and trainer cannot read requests (403)', async () => {
      expect((await finance.get('/api/v1/training-requests')).status).toBe(403);
      expect((await trainer.get('/api/v1/training-requests')).status).toBe(403);
    });

    it('a manager can read but not create requests (403)', async () => {
      expect((await manager.get('/api/v1/training-requests')).status).toBe(200);
      const res = await manager.post('/api/v1/training-requests').send({ companyId, courseId, participantCount: 5 });
      expect(res.status).toBe(403);
    });

    it('unauthenticated access is 401', async () => {
      const res = await (await import('supertest')).default(app.getHttpServer()).get('/api/v1/training-requests');
      expect(res.status).toBe(401);
    });

    it('only administrators can change the approval chain', async () => {
      const body = { steps: CHAIN };
      expect((await ops.put('/api/v1/approval-config').send(body)).status).toBe(403);
      expect((await manager.put('/api/v1/approval-config').send(body)).status).toBe(403);
      expect((await admin.put('/api/v1/approval-config').send(body)).status).toBe(200);
    });
  });

  describe('creating and editing', () => {
    it('refuses a date that does not exist (31 February), instead of rolling it into March', async () => {
      const res = await ops.post('/api/v1/training-requests').send({ companyId, courseId, participantCount: 3, preferredStart: '2027-02-31' });
      expect(res.status).toBe(400);
    });

    it('creates a draft with an REQ reference and an estimated fee in integer sen', async () => {
      const r = await mkRequest({ participantCount: 12 });
      expect(r.reference).toMatch(/^REQ-\d{6,}$/);
      const full = await getReq(r.id);
      expect(full.status).toBe('DRAFT');
      expect(full.estimatedFeeSen).toBe(12 * 150_000);
      expect(full.topic).toContain(TAG); // topic defaults to the course name
      expect(full.steps).toHaveLength(0);
    });

    it.each([
      ['no course and no topic', { courseId: null }],
      ['zero participants', { participantCount: 0 }],
      ['fractional participants', { participantCount: 2.5 }],
      ['end before start', { preferredStart: '2040-05-10', preferredEnd: '2040-05-01' }],
    ])('rejects %s (400)', async (_l, over) => {
      const res = await ops.post('/api/v1/training-requests').send({ companyId, courseId, participantCount: 5, ...over });
      expect(res.status).toBe(400);
    });

    it('rejects an unknown company (404) and an archived company (409)', async () => {
      const missing = await ops.post('/api/v1/training-requests').send({
        companyId: '00000000-0000-4000-8000-000000000000', courseId, participantCount: 5,
      });
      expect(missing.status).toBe(404);

      const c = await ops.post('/api/v1/companies').send({ name: `${TAG} Archived ${next()}` });
      await ops.post(`/api/v1/companies/${c.body.data.id}/archive`);
      const archived = await ops.post('/api/v1/training-requests').send({ companyId: c.body.data.id, courseId, participantCount: 5 });
      expect(archived.status).toBe(409);
      expect(archived.body.error.code).toBe('COMPANY_ARCHIVED');
    });

    it('allows a topic-only request without a course (no fee estimate)', async () => {
      const r = await mkRequest({ courseId: null, topic: 'Cybersecurity awareness' });
      const full = await getReq(r.id);
      expect(full.estimatedFeeSen).toBeNull();
      expect(full.topic).toBe('Cybersecurity awareness');
    });

    it('edits a draft and recalculates the fee, but not a submitted request', async () => {
      const r = await mkRequest({ participantCount: 4 });
      const edited = await ops.patch(`/api/v1/training-requests/${r.id}`).send({ participantCount: 6 });
      expect(edited.status).toBe(200);
      expect(edited.body.data.estimatedFeeSen).toBe(6 * 150_000);

      await ops.post(`/api/v1/training-requests/${r.id}/submit`);
      const late = await ops.patch(`/api/v1/training-requests/${r.id}`).send({ participantCount: 9 });
      expect(late.status).toBe(409);
      expect(late.body.error.code).toBe('REQUEST_NOT_EDITABLE');
    });
  });

  describe('approval workflow', () => {
    it('submitting snapshots the configured chain; submitting twice is rejected', async () => {
      const r = await mkSubmitted();
      const full = await getReq(r.id);
      expect(full.status).toBe('SUBMITTED');
      expect(full.steps.map((s: { name: string; status: string }) => `${s.name}:${s.status}`)).toEqual([
        'Operations review:PENDING', 'Manager approval:PENDING',
      ]);
      const again = await ops.post(`/api/v1/training-requests/${r.id}/submit`);
      expect(again.status).toBe(409);
    });

    it('runs the full chain: creator blocked, wrong role blocked, then approved by two different people', async () => {
      const r = await mkSubmitted();

      // The creator (ops) holds the step-1 role and the permission, yet may not approve their own request.
      const self = await decide(ops, r.id, 'APPROVED');
      expect(self.status).toBe(403);
      expect(self.body.error.code).toBe('SELF_APPROVAL');

      // A manager is the wrong role for step 1.
      const wrongRole = await decide(manager, r.id, 'APPROVED');
      expect(wrongRole.status).toBe(403);
      expect(wrongRole.body.error.code).toBe('NOT_APPROVER_FOR_STEP');

      // Finance has no approval permission at all.
      expect((await decide(finance, r.id, 'APPROVED')).status).toBe(403);

      // An administrator may decide step 1...
      const step1 = await decide(admin, r.id, 'APPROVED', 'Looks fine');
      expect(step1.status).toBe(200);
      expect(step1.body.data.status).toBe('SUBMITTED');
      expect(step1.body.data.currentStep.name).toBe('Manager approval');

      // ...but the same person may not also decide step 2 (four-eyes).
      const twice = await decide(admin, r.id, 'APPROVED');
      expect(twice.status).toBe(403);
      expect(twice.body.error.code).toBe('ALREADY_DECIDED');

      const step2 = await decide(manager, r.id, 'APPROVED');
      expect(step2.status).toBe(200);
      expect(step2.body.data.status).toBe('APPROVED');
      expect(step2.body.data.steps.every((s: { status: string }) => s.status === 'APPROVED')).toBe(true);

      // A finished request cannot be decided again.
      const late = await decide(manager, r.id, 'REJECTED', 'too late');
      expect(late.status).toBe(409);
      expect(late.body.error.code).toBe('REQUEST_NOT_PENDING');
    });

    it('rejection needs a reason, ends the request and skips the remaining steps', async () => {
      const r = await mkSubmitted();
      const noReason = await decide(admin, r.id, 'REJECTED');
      expect(noReason.status).toBe(400);

      const rejected = await decide(admin, r.id, 'REJECTED', 'Budget not approved');
      expect(rejected.status).toBe(200);
      expect(rejected.body.data.status).toBe('REJECTED');
      expect(rejected.body.data.steps.map((s: { status: string }) => s.status)).toEqual(['REJECTED', 'SKIPPED']);
      expect(rejected.body.data.currentStep).toBeNull();
    });

    it('cannot decide a draft request (409)', async () => {
      const r = await mkRequest();
      expect((await decide(admin, r.id, 'APPROVED')).status).toBe(409);
    });

    it('cancelling needs a reason, skips pending steps, and is refused once approved', async () => {
      const r = await mkSubmitted();
      expect((await ops.post(`/api/v1/training-requests/${r.id}/cancel`).send({ reason: '' })).status).toBe(400);
      const res = await ops.post(`/api/v1/training-requests/${r.id}/cancel`).send({ reason: 'Client postponed' });
      expect(res.status).toBe(200);
      expect(res.body.data.status).toBe('CANCELLED');
      expect(res.body.data.steps.every((s: { status: string }) => s.status === 'SKIPPED')).toBe(true);
      expect((await decide(admin, r.id, 'APPROVED')).status).toBe(409);

      const done = await mkSubmitted();
      await decide(admin, done.id, 'APPROVED');
      await decide(manager, done.id, 'APPROVED');
      const late = await ops.post(`/api/v1/training-requests/${done.id}/cancel`).send({ reason: 'changed my mind' });
      expect(late.status).toBe(409);
      expect(late.body.error.code).toBe('REQUEST_NOT_CANCELLABLE');
    });

    it('the approver inbox shows a request only to someone who can act on it now', async () => {
      const r = await mkSubmitted();
      const ids = async (who: Agent) =>
        (await who.get('/api/v1/training-requests/pending-approval')).body.data.items.map((x: { id: string }) => x.id);

      expect(await ids(admin)).toContain(r.id);
      expect(await ids(manager)).not.toContain(r.id); // step 1 is waiting for operations
      expect(await ids(ops)).not.toContain(r.id); // the creator never sees their own request

      await decide(admin, r.id, 'APPROVED');
      expect(await ids(manager)).toContain(r.id);
      expect(await ids(admin)).not.toContain(r.id); // admin already decided
    });

    it('the detail tells each user whether they can decide', async () => {
      const r = await mkSubmitted();
      expect((await admin.get(`/api/v1/training-requests/${r.id}`)).body.data.canDecide).toBe(true);
      const asOps = (await ops.get(`/api/v1/training-requests/${r.id}`)).body.data;
      expect(asOps.canDecide).toBe(false);
      expect(asOps.decideBlockedReason).toMatch(/created/i);
    });

    it('concurrency: one person firing many approvals at once only ever decides one step', async () => {
      const r = await mkSubmitted();
      const results = await Promise.all(Array.from({ length: 6 }, () => decide(admin, r.id, 'APPROVED')));
      expect(results.filter((x) => x.status === 200)).toHaveLength(1);
      expect(results.filter((x) => x.status === 403)).toHaveLength(5);
      const full = await getReq(r.id);
      expect(full.status).toBe('SUBMITTED');
      expect(full.steps.map((s: { status: string }) => s.status)).toEqual(['APPROVED', 'PENDING']);
    });

    it('concurrency: approve racing reject on the same step leaves exactly one decision', async () => {
      const r = await mkSubmitted();
      const [a, b] = await Promise.all([decide(admin, r.id, 'APPROVED'), decide(admin, r.id, 'REJECTED', 'no')]);
      // Whichever wins, the loser is refused: 409 if the request already ended, 403 if it moved to a step this person may not decide.
      const statuses = [a.status, b.status].sort();
      expect(statuses[0]).toBe(200);
      expect([403, 409]).toContain(statuses[1]);
      const rows = await prisma.approvalStep.findMany({ where: { requestId: r.id, decidedById: { not: null } } });
      expect(rows).toHaveLength(1);
    });
  });

  describe('history and configuration', () => {
    it('records every step of the lifecycle in the request history', async () => {
      const r = await mkSubmitted();
      await decide(admin, r.id, 'APPROVED', 'ok');
      const res = await ops.get(`/api/v1/training-requests/${r.id}/history`);
      expect(res.status).toBe(200);
      const actions = res.body.data.map((h: { action: string }) => h.action);
      expect(actions).toEqual(expect.arrayContaining(['CREATE', 'SUBMIT', 'APPROVE']));
    });

    it('changing the chain does not alter a request already in flight', async () => {
      const r = await mkSubmitted();
      const three = [...CHAIN, { name: 'Director sign-off', roleName: 'ADMIN' }];
      expect((await admin.put('/api/v1/approval-config').send({ steps: three })).status).toBe(200);
      try {
        expect((await getReq(r.id)).steps).toHaveLength(2);
        const fresh = await mkSubmitted();
        expect((await getReq(fresh.id)).steps).toHaveLength(3);
      } finally {
        await admin.put('/api/v1/approval-config').send({ steps: CHAIN });
      }
    });

    it.each([
      ['no steps', { steps: [] }],
      ['an unknown role', { steps: [{ name: 'Step', roleName: 'JANITOR' }] }],
      ['too many steps', { steps: Array.from({ length: 6 }, (_, i) => ({ name: `Step ${i}`, roleName: 'MANAGER' })) }],
    ])('rejects a chain with %s (400)', async (_l, body) => {
      expect((await admin.put('/api/v1/approval-config').send(body)).status).toBe(400);
    });

    it('the database refuses a decided step with no decider', async () => {
      const r = await mkSubmitted();
      const step = await prisma.approvalStep.findFirstOrThrow({ where: { requestId: r.id } });
      await expect(
        prisma.approvalStep.update({ where: { id: step.id }, data: { status: 'APPROVED' } }),
      ).rejects.toThrow();
    });
  });

  describe('notifications', () => {
    const ids: string[] = [];
    afterAll(async () => {
      await purgeNotificationTraces(prisma, ids.map((i) => `/requests/${i}`));
    });
    const about = async (who: Agent, id: string) => {
      const res = await who.get('/api/v1/notifications').query({ pageSize: 100 });
      expect(res.status).toBe(200);
      return (res.body.data.items as { id: string; type: string; title: string; body: string | null; link: string; readAt: string | null }[]).filter(
        (n) => n.link === `/requests/${id}`,
      );
    };

    it('submitting tells the approvers (not the creator); each step tells the next; the end tells the creator', async () => {
      const r = await mkSubmitted();
      ids.push(r.id);
      expect((await about(admin, r.id)).map((n) => n.type)).toEqual(['APPROVAL_WAITING']);
      expect(await about(ops, r.id)).toHaveLength(0); // creator is not asked to approve their own request
      expect(await about(manager, r.id)).toHaveLength(0); // step 2 is not reached yet

      expect((await decide(admin, r.id, 'APPROVED')).status).toBe(200);
      expect((await about(manager, r.id)).map((n) => n.type)).toEqual(['APPROVAL_WAITING']);
      expect(await about(admin, r.id)).toHaveLength(1); // admin already decided: not asked again

      expect((await decide(manager, r.id, 'APPROVED')).status).toBe(200);
      const done = await about(ops, r.id);
      expect(done.map((n) => n.type)).toEqual(['REQUEST_APPROVED']);
      expect(done[0].link).toBe(`/requests/${r.id}`);
    });

    it('a rejection tells the creator with the reason', async () => {
      const r = await mkSubmitted();
      ids.push(r.id);
      expect((await decide(admin, r.id, 'REJECTED', 'Budget is not available')).status).toBe(200);
      const n = await about(ops, r.id);
      expect(n).toHaveLength(1);
      expect(n[0].type).toBe('REQUEST_REJECTED');
      expect(n[0].body).toContain('Budget is not available');
    });

    it('a refused decision creates no notification', async () => {
      const r = await mkSubmitted();
      ids.push(r.id);
      const before = (await about(admin, r.id)).length;
      expect((await decide(ops, r.id, 'APPROVED')).status).toBe(403); // creator cannot approve
      expect(await about(ops, r.id)).toHaveLength(0);
      expect(await about(admin, r.id)).toHaveLength(before);
    });

    it('people only see and change their own notifications', async () => {
      const r = await mkSubmitted();
      ids.push(r.id);
      const [mine] = await about(admin, r.id);
      expect((await manager.post(`/api/v1/notifications/${mine.id}/read`)).status).toBe(404);
      expect((await about(admin, r.id))[0].readAt).toBeNull();
      const before = (await admin.get('/api/v1/notifications/unread-count')).body.data.count as number;
      const read = await admin.post(`/api/v1/notifications/${mine.id}/read`);
      expect(read.status).toBe(200);
      expect(read.body.data.count).toBe(before - 1);
      expect((await admin.post(`/api/v1/notifications/${mine.id}/read`)).status).toBe(200); // idempotent
      expect((await about(admin, r.id))[0].readAt).not.toBeNull();
      expect((await admin.post('/api/v1/notifications/not-a-uuid/read')).status).toBe(400);
      const request = (await import('supertest')).default;
      expect((await request(app.getHttpServer()).get('/api/v1/notifications')).status).toBe(401);
    });

    it('unread filter and read-all work', async () => {
      const r = await mkSubmitted();
      ids.push(r.id);
      const unread = await manager.get('/api/v1/notifications').query({ unread: 'true', pageSize: 100 });
      expect(unread.body.data.items.every((n: { readAt: string | null }) => n.readAt === null)).toBe(true);
      expect((await manager.post('/api/v1/notifications/read-all')).status).toBe(200);
      expect((await manager.get('/api/v1/notifications/unread-count')).body.data.count).toBe(0);
    });
  });

  describe('scheduling an approved request', () => {
    const SLOT = Date.UTC(2047, 0, 1) + (Date.now() % 200) * 5 * 86_400_000;
    let slotN = 0;
    const slot = () => {
      const start = new Date(SLOT + ++slotN * 3 * 86_400_000 + 8 * 3_600_000);
      return { startsAt: start.toISOString(), endsAt: new Date(start.getTime() + 8 * 3_600_000).toISOString() };
    };
    const mkApproved = async (over: Record<string, unknown> = {}) => {
      const r = await mkSubmitted({ venue: 'Client site, Shah Alam', ...over });
      expect((await decide(admin, r.id, 'APPROVED')).status).toBe(200);
      expect((await decide(manager, r.id, 'APPROVED')).status).toBe(200);
      return r;
    };
    const schedule = (who: Agent, id: string, body: Record<string, unknown> = slot()) =>
      who.post(`/api/v1/training-requests/${id}/create-session`).send(body);
    const sessionsFor = (cid: string) => prisma.trainingSession.count({ where: { companyId: cid } });

    it('only approved requests can be scheduled', async () => {
      const draft = await mkRequest();
      expect((await schedule(ops, draft.id)).body.error.code).toBe('REQUEST_NOT_APPROVED');
      const submitted = await mkSubmitted();
      expect((await schedule(ops, submitted.id)).status).toBe(409);
    });

    it('needs both request and session write permission (backend 403)', async () => {
      const r = await mkApproved();
      expect((await schedule(manager, r.id)).status).toBe(403);
      expect((await schedule(finance, r.id)).status).toBe(403);
      expect((await schedule(trainer, r.id)).status).toBe(403);
      expect((await (await import('supertest')).default(app.getHttpServer()).post(`/api/v1/training-requests/${r.id}/create-session`).send(slot())).status).toBe(401);
    });

    it('creates an in-house session from the request, once, and keeps the request APPROVED', async () => {
      const r = await mkApproved({ participantCount: 12 });
      const res = await schedule(ops, r.id);
      expect(res.status).toBe(201);
      const session = (await ops.get(`/api/v1/sessions/${res.body.data.sessionId}`)).body.data;
      expect(session).toMatchObject({ courseId, companyId, capacity: 12, deliveryMode: 'IN_PERSON', venue: 'Client site, Shah Alam', status: 'DRAFT' });
      const after = await getReq(r.id);
      expect(after.status).toBe('APPROVED');
      expect(after.session).toMatchObject({ id: session.id, reference: session.reference });

      const again = await schedule(ops, r.id);
      expect(again.status).toBe(409);
      expect(again.body.error.code).toBe('SESSION_ALREADY_CREATED');
      const logs = await prisma.auditLog.findMany({ where: { entity: 'TrainingRequest', entityId: r.id, action: 'SCHEDULE' } });
      expect(logs).toHaveLength(1);
    });

    it('a failure leaves nothing behind: no session, request still unscheduled', async () => {
      const r = await mkApproved();
      const before = await sessionsFor(companyId);
      expect((await schedule(ops, r.id, { ...slot(), capacity: 31 })).status).toBe(400); // course maximum is 30
      const { startsAt, endsAt } = slot();
      expect((await schedule(ops, r.id, { startsAt: endsAt, endsAt: startsAt })).status).toBe(400); // ends before it starts
      expect((await schedule(ops, r.id, { startsAt: 'next week' })).status).toBe(400);
      expect(await sessionsFor(companyId)).toBe(before);
      expect((await getReq(r.id)).session).toBeNull();
      expect((await schedule(ops, r.id)).status).toBe(201); // and it can still be scheduled properly afterwards
    });

    it('a request with no catalogue course must be scheduled by hand', async () => {
      const r = await mkApproved({ courseId: null, topic: `${TAG} bespoke workshop` });
      const res = await schedule(ops, r.id);
      expect(res.status).toBe(409);
      expect(res.body.error.code).toBe('NO_CATALOGUE_COURSE');
    });

    it('five simultaneous attempts create exactly one session', async () => {
      const r = await mkApproved();
      const before = await sessionsFor(companyId);
      const body = slot();
      const results = await Promise.all(Array.from({ length: 5 }, (_, i) => schedule(i % 2 ? ops : admin, r.id, body)));
      expect(results.filter((x) => x.status === 201)).toHaveLength(1);
      expect(results.filter((x) => x.status === 409)).toHaveLength(4);
      expect(await sessionsFor(companyId)).toBe(before + 1);
    });

    it('the database refuses a session link on a request that is not approved', async () => {
      const r = await mkSubmitted();
      const other = await prisma.trainingSession.findFirstOrThrow({ where: { companyId } });
      await expect(prisma.trainingRequest.update({ where: { id: r.id }, data: { sessionId: other.id } })).rejects.toThrow();
    });
  });
});
