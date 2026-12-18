import { ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { AuditService } from '../audit/audit.service.js';
import type { AuthUser } from '../auth/auth.types.js';
import { pageMeta } from '../common/pagination.js';
import { nextReference } from '../common/reference.js';
import { PrismaService } from '../database/prisma.service.js';
import { NotificationsService } from '../notifications/notifications.service.js';
import { SessionsService } from '../sessions/sessions.service.js';
import type { Prisma } from '../generated/client.js';
import type {
  ApprovalConfigDto,
  CancelRequestDto,
  CreateRequestDto,
  CreateSessionFromRequestDto,
  DecisionDto,
  ListRequestsQuery,
  UpdateRequestDto,
} from './requests.schemas.js';

type Db = Prisma.TransactionClient;

const notFound = () => new NotFoundException({ code: 'REQUEST_NOT_FOUND', message: 'Training request not found' });
const conflict = (code: string, message: string) => new ConflictException({ code, message });
const forbidden = (code: string, message: string) => new ForbiddenException({ code, message });

// Administrators may decide any step. Everyone else must hold the role the step names.
const ADMIN_ROLES = ['ADMIN', 'SUPER_ADMIN'];

interface StepLike {
  stepOrder: number;
  roleName: string;
  status: string;
  decidedById: string | null;
}

/**
 * Why this user may NOT decide the request's current step (null = they may).
 * One function drives both the API check and the "can I approve?" flag shown in the UI,
 * so the two can never disagree.
 */
export function approvalBlock(
  user: Pick<AuthUser, 'id' | 'role' | 'permissions'>,
  request: { status: string; createdById: string },
  steps: StepLike[],
): { code: string; message: string; status: 403 | 409 } | null {
  if (request.status !== 'SUBMITTED') {
    return { code: 'REQUEST_NOT_PENDING', message: 'This request is not awaiting a decision', status: 409 };
  }
  const current = steps.filter((s) => s.status === 'PENDING').sort((a, b) => a.stepOrder - b.stepOrder)[0];
  if (!current) {
    return { code: 'NO_PENDING_STEP', message: 'There is no pending approval step', status: 409 };
  }
  if (!user.permissions.includes('approval:decide')) {
    return { code: 'FORBIDDEN', message: 'You do not have permission to decide approvals', status: 403 };
  }
  if (user.role !== current.roleName && !ADMIN_ROLES.includes(user.role)) {
    return { code: 'NOT_APPROVER_FOR_STEP', message: 'This step is waiting for a different role', status: 403 };
  }
  if (request.createdById === user.id) {
    return { code: 'SELF_APPROVAL', message: 'You cannot approve a request you created', status: 403 };
  }
  if (steps.some((s) => s.decidedById === user.id)) {
    return { code: 'ALREADY_DECIDED', message: 'You already decided an earlier step of this request', status: 403 };
  }
  return null;
}

@Injectable()
export class RequestsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly notifications: NotificationsService,
    private readonly sessions: SessionsService,
  ) {}

  // Tells the people who may decide `step` that a request is waiting. The creator and anyone who already
  // decided an earlier step are left out, because they could not act on it anyway.
  private async notifyWaiting(tx: Db, r: { id: string; reference: string; topic: string; createdById: string }, roleName: string, stepName: string, decidedBy: string[]) {
    const ids = await this.notifications.usersWithRoles(tx, [roleName, ...ADMIN_ROLES], [r.createdById, ...decidedBy]);
    await this.notifications.notify(tx, ids, {
      type: 'APPROVAL_WAITING', title: `Approval needed: ${r.topic}`, body: `${r.reference} is waiting at "${stepName}"`, link: `/requests/${r.id}`,
    });
  }

  // Serialises every change to one request: two people approving at once queue here.
  private async lock(tx: Db, id: string) {
    const rows = await tx.$queryRaw<{ id: string }[]>`SELECT id FROM training_requests WHERE id = ${id}::uuid FOR UPDATE`;
    if (rows.length === 0) throw notFound();
  }

  private readonly listInclude = {
    company: { select: { id: true, name: true } },
    course: { select: { id: true, name: true, code: true } },
    session: { select: { id: true, reference: true, status: true } },
    createdBy: { select: { id: true, fullName: true } },
    steps: { orderBy: { stepOrder: 'asc' as const } },
  };

  private withCurrentStep<T extends { steps: { status: string; name: string; stepOrder: number }[] }>(r: T) {
    const current = r.steps.find((s) => s.status === 'PENDING');
    return { ...r, currentStep: current ? { stepOrder: current.stepOrder, name: current.name } : null };
  }

  async list(q: ListRequestsQuery) {
    const where: Prisma.TrainingRequestWhereInput = {
      ...(q.status ? { status: q.status } : {}),
      ...(q.companyId ? { companyId: q.companyId } : {}),
      ...(q.search
        ? {
            OR: [
              { reference: { contains: q.search, mode: 'insensitive' } },
              { topic: { contains: q.search, mode: 'insensitive' } },
              { company: { name: { contains: q.search, mode: 'insensitive' } } },
            ],
          }
        : {}),
    };
    const [rows, total] = await Promise.all([
      this.prisma.trainingRequest.findMany({
        where, include: this.listInclude, orderBy: { createdAt: 'desc' },
        skip: (q.page - 1) * q.pageSize, take: q.pageSize,
      }),
      this.prisma.trainingRequest.count({ where }),
    ]);
    return { items: rows.map((r) => this.withCurrentStep(r)), meta: pageMeta(q.page, q.pageSize, total) };
  }

  // The approver's inbox: submitted requests whose current step this user may decide right now.
  async pendingFor(user: AuthUser) {
    const rows = await this.prisma.trainingRequest.findMany({
      where: { status: 'SUBMITTED' },
      include: this.listInclude,
      orderBy: { submittedAt: 'asc' },
      take: 200,
    });
    const items = rows.filter((r) => approvalBlock(user, r, r.steps) === null).map((r) => this.withCurrentStep(r));
    return { items, meta: pageMeta(1, Math.max(1, items.length), items.length) };
  }

  async get(id: string, user: AuthUser) {
    const r = await this.prisma.trainingRequest.findUnique({
      where: { id },
      include: {
        company: { select: { id: true, name: true, reference: true } },
        course: { select: { id: true, name: true, code: true, feeSen: true } },
        session: { select: { id: true, reference: true, status: true } },
        createdBy: { select: { id: true, fullName: true } },
        steps: { orderBy: { stepOrder: 'asc' }, include: { decidedBy: { select: { id: true, fullName: true } } } },
      },
    });
    if (!r) throw notFound();
    const block = approvalBlock(user, r, r.steps);
    return {
      ...this.withCurrentStep(r),
      canDecide: block === null,
      decideBlockedReason: block && r.status === 'SUBMITTED' ? block.message : null,
    };
  }

  async history(id: string) {
    const exists = await this.prisma.trainingRequest.findUnique({ where: { id }, select: { id: true } });
    if (!exists) throw notFound();
    return this.prisma.auditLog.findMany({
      where: { entity: 'TrainingRequest', entityId: id },
      orderBy: { createdAt: 'desc' },
      take: 200,
      select: {
        id: true, action: true, before: true, after: true, createdAt: true,
        user: { select: { fullName: true, role: { select: { name: true } } } },
      },
    });
  }

  // ----- writes -----

  private async resolveLinks(tx: Db, companyId: string, courseId: string | null | undefined) {
    const company = await tx.company.findUnique({ where: { id: companyId }, select: { status: true } });
    if (!company) throw new NotFoundException({ code: 'COMPANY_NOT_FOUND', message: 'Company not found' });
    if (company.status !== 'ACTIVE') throw conflict('COMPANY_ARCHIVED', 'This company is archived');
    if (!courseId) return null;
    const course = await tx.course.findUnique({ where: { id: courseId } });
    if (!course) throw new NotFoundException({ code: 'COURSE_NOT_FOUND', message: 'Course not found' });
    if (course.status !== 'ACTIVE') throw conflict('COURSE_ARCHIVED', 'This course is archived');
    return course;
  }

  private toDate = (d: string | null | undefined) => (d ? new Date(`${d}T00:00:00.000Z`) : null);

  // Runs inside the caller's transaction so other modules (the AI inbox) can create a request atomically.
  async createInTx(tx: Db, dto: CreateRequestDto, user: AuthUser) {
    const course = await this.resolveLinks(tx, dto.companyId, dto.courseId);
    const created = await tx.trainingRequest.create({
      data: {
        reference: await nextReference(tx, 'REQ'),
        companyId: dto.companyId,
        courseId: course?.id ?? null,
        topic: dto.topic ?? course!.name,
        participantCount: dto.participantCount,
        preferredStart: this.toDate(dto.preferredStart),
        preferredEnd: this.toDate(dto.preferredEnd),
        deliveryMode: dto.deliveryMode,
        venue: dto.venue ?? null,
        notes: dto.notes ?? null,
        estimatedFeeSen: course ? course.feeSen * dto.participantCount : null,
        source: dto.source,
        createdById: user.id,
      },
    });
    await this.audit.record(tx, {
      userId: user.id, action: 'CREATE', entity: 'TrainingRequest', entityId: created.id,
      after: { reference: created.reference, topic: created.topic, participantCount: created.participantCount, source: created.source },
    });
    return created;
  }

  async create(dto: CreateRequestDto, user: AuthUser) {
    const created = await this.prisma.$transaction((tx) => this.createInTx(tx, dto, user));
    return this.get(created.id, user);
  }

  async update(id: string, dto: UpdateRequestDto, user: AuthUser) {
    await this.prisma.$transaction(async (tx) => {
      await this.lock(tx, id);
      const before = await tx.trainingRequest.findUniqueOrThrow({ where: { id } });
      if (before.status !== 'DRAFT') {
        throw conflict('REQUEST_NOT_EDITABLE', 'Only draft requests can be edited');
      }
      const courseId = dto.courseId === undefined ? before.courseId : dto.courseId;
      const course = await this.resolveLinks(tx, before.companyId, courseId);
      const count = dto.participantCount ?? before.participantCount;
      const start = dto.preferredStart === undefined ? before.preferredStart : this.toDate(dto.preferredStart);
      const end = dto.preferredEnd === undefined ? before.preferredEnd : this.toDate(dto.preferredEnd);
      if (start && end && end < start) {
        throw conflict('INVALID_DATES', 'End date must not be before start date');
      }
      const after = await tx.trainingRequest.update({
        where: { id },
        data: {
          courseId: course?.id ?? null,
          topic: dto.topic ?? (course && dto.courseId ? course.name : before.topic),
          participantCount: count,
          preferredStart: start,
          preferredEnd: end,
          ...(dto.deliveryMode ? { deliveryMode: dto.deliveryMode } : {}),
          ...(dto.venue !== undefined ? { venue: dto.venue } : {}),
          ...(dto.notes !== undefined ? { notes: dto.notes } : {}),
          estimatedFeeSen: course ? course.feeSen * count : null,
        },
      });
      await this.audit.record(tx, {
        userId: user.id, action: 'UPDATE', entity: 'TrainingRequest', entityId: id,
        before: { topic: before.topic, participantCount: before.participantCount },
        after: { topic: after.topic, participantCount: after.participantCount },
      });
    });
    return this.get(id, user);
  }

  // Submitting copies the CURRENT approval chain onto the request. Later edits to the
  // configuration do not change a request already in flight.
  async submit(id: string, user: AuthUser) {
    await this.prisma.$transaction(async (tx) => {
      await this.lock(tx, id);
      const r = await tx.trainingRequest.findUniqueOrThrow({ where: { id } });
      if (r.status !== 'DRAFT') throw conflict('REQUEST_NOT_DRAFT', 'Only draft requests can be submitted');
      const course = await this.resolveLinks(tx, r.companyId, r.courseId);
      const templates = await tx.approvalStepTemplate.findMany({ orderBy: { stepOrder: 'asc' } });
      if (templates.length === 0) {
        throw conflict('NO_APPROVAL_STEPS', 'No approval steps are configured. Ask an administrator to set them up.');
      }
      await tx.approvalStep.createMany({
        data: templates.map((t) => ({ requestId: id, stepOrder: t.stepOrder, name: t.name, roleName: t.roleName })),
      });
      await tx.trainingRequest.update({
        where: { id },
        data: {
          status: 'SUBMITTED',
          submittedAt: new Date(),
          estimatedFeeSen: course ? course.feeSen * r.participantCount : r.estimatedFeeSen,
        },
      });
      await this.audit.record(tx, {
        userId: user.id, action: 'SUBMIT', entity: 'TrainingRequest', entityId: id,
        before: { status: 'DRAFT' }, after: { status: 'SUBMITTED', steps: templates.map((t) => t.name) },
      });
      await this.notifyWaiting(tx, r, templates[0].roleName, templates[0].name, []);
    });
    return this.get(id, user);
  }

  async decide(id: string, dto: DecisionDto, user: AuthUser) {
    await this.prisma.$transaction(async (tx) => {
      await this.lock(tx, id);
      const r = await tx.trainingRequest.findUniqueOrThrow({ where: { id }, include: { steps: true } });
      const block = approvalBlock(user, r, r.steps);
      if (block) {
        throw block.status === 403 ? forbidden(block.code, block.message) : conflict(block.code, block.message);
      }
      const current = r.steps.filter((s) => s.status === 'PENDING').sort((a, b) => a.stepOrder - b.stepOrder)[0];
      const now = new Date();

      await tx.approvalStep.update({
        where: { id: current.id },
        data: { status: dto.decision, decidedById: user.id, decidedAt: now, comment: dto.comment ?? null },
      });

      let requestStatus: 'SUBMITTED' | 'APPROVED' | 'REJECTED' = 'SUBMITTED';
      if (dto.decision === 'REJECTED') {
        requestStatus = 'REJECTED';
        // Steps after a rejection will never be reached.
        await tx.approvalStep.updateMany({
          where: { requestId: id, status: 'PENDING', stepOrder: { gt: current.stepOrder } },
          data: { status: 'SKIPPED' },
        });
      } else if (!r.steps.some((s) => s.status === 'PENDING' && s.id !== current.id)) {
        requestStatus = 'APPROVED';
      }
      if (requestStatus !== 'SUBMITTED') {
        await tx.trainingRequest.update({ where: { id }, data: { status: requestStatus, decidedAt: now } });
      }
      await this.audit.record(tx, {
        userId: user.id, action: dto.decision === 'APPROVED' ? 'APPROVE' : 'REJECT',
        entity: 'TrainingRequest', entityId: id,
        before: { status: r.status },
        after: { status: requestStatus, step: current.name, comment: dto.comment ?? null },
      });
      if (requestStatus === 'SUBMITTED') {
        const next = r.steps.filter((s) => s.status === 'PENDING' && s.id !== current.id).sort((a, b) => a.stepOrder - b.stepOrder)[0];
        const decidedBy = [user.id, ...r.steps.map((s) => s.decidedById).filter((x): x is string => !!x)];
        await this.notifyWaiting(tx, r, next.roleName, next.name, decidedBy);
      } else {
        const approved = requestStatus === 'APPROVED';
        await this.notifications.notify(tx, [r.createdById], {
          type: approved ? 'REQUEST_APPROVED' : 'REQUEST_REJECTED',
          title: `${approved ? 'Approved' : 'Rejected'}: ${r.topic}`,
          body: dto.comment ? `${r.reference} - "${dto.comment}"` : r.reference,
          link: `/requests/${r.id}`,
        });
      }
    });
    return this.get(id, user);
  }

  // Turns an approved request into a real session, once. Atomic: the request row is locked, so two people clicking
  // at the same moment create one session, and a failure while creating it (clash, bad date) leaves nothing behind.
  async createSession(id: string, dto: CreateSessionFromRequestDto, user: AuthUser) {
    const sessionId = await this.prisma.$transaction(async (tx) => {
      await this.lock(tx, id);
      const r = await tx.trainingRequest.findUniqueOrThrow({ where: { id } });
      if (r.status !== 'APPROVED') throw conflict('REQUEST_NOT_APPROVED', 'Only an approved request can be scheduled');
      if (r.sessionId) throw conflict('SESSION_ALREADY_CREATED', 'A session was already created for this request');
      if (!r.courseId) {
        throw conflict('NO_CATALOGUE_COURSE', 'This request has no catalogue course. Create the session manually from Training Sessions.');
      }
      const session = await this.sessions.createInTx(
        tx,
        {
          courseId: r.courseId,
          companyId: r.companyId, // an in-house session for the client who asked
          deliveryMode: r.deliveryMode,
          startsAt: dto.startsAt,
          endsAt: dto.endsAt,
          venue: dto.venue !== undefined ? dto.venue : r.venue,
          onlineUrl: dto.onlineUrl,
          capacity: dto.capacity ?? r.participantCount,
          trainerIds: dto.trainerIds,
        },
        user,
      );
      await tx.trainingRequest.update({ where: { id }, data: { sessionId: session.id } });
      await this.audit.record(tx, {
        userId: user.id, action: 'SCHEDULE', entity: 'TrainingRequest', entityId: id,
        before: { sessionId: null }, after: { sessionId: session.id, session: session.reference },
      });
      return session.id;
    });
    return { sessionId };
  }

  async cancel(id: string, dto: CancelRequestDto, user: AuthUser) {
    await this.prisma.$transaction(async (tx) => {
      await this.lock(tx, id);
      const r = await tx.trainingRequest.findUniqueOrThrow({ where: { id } });
      if (r.status !== 'DRAFT' && r.status !== 'SUBMITTED') {
        throw conflict('REQUEST_NOT_CANCELLABLE', 'Only draft or submitted requests can be cancelled');
      }
      await tx.approvalStep.updateMany({ where: { requestId: id, status: 'PENDING' }, data: { status: 'SKIPPED' } });
      await tx.trainingRequest.update({
        where: { id },
        data: { status: 'CANCELLED', cancelReason: dto.reason, decidedAt: new Date() },
      });
      await this.audit.record(tx, {
        userId: user.id, action: 'CANCEL', entity: 'TrainingRequest', entityId: id,
        before: { status: r.status }, after: { status: 'CANCELLED', reason: dto.reason },
      });
    });
    return this.get(id, user);
  }

  // ----- approval chain configuration -----

  getConfig() {
    return this.prisma.approvalStepTemplate.findMany({
      orderBy: { stepOrder: 'asc' },
      select: { stepOrder: true, name: true, roleName: true },
    });
  }

  async setConfig(dto: ApprovalConfigDto, user: AuthUser) {
    await this.prisma.$transaction(async (tx) => {
      const before = await tx.approvalStepTemplate.findMany({ orderBy: { stepOrder: 'asc' } });
      await tx.approvalStepTemplate.deleteMany();
      await tx.approvalStepTemplate.createMany({
        data: dto.steps.map((s, i) => ({ stepOrder: i + 1, name: s.name, roleName: s.roleName })),
      });
      await this.audit.record(tx, {
        userId: user.id, action: 'CONFIGURE', entity: 'ApprovalConfig', entityId: 'default',
        before: { steps: before.map((s) => `${s.name} (${s.roleName})`) },
        after: { steps: dto.steps.map((s) => `${s.name} (${s.roleName})`) },
      });
    });
    return this.getConfig();
  }
}
