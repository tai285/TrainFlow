import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { AuditService } from '../audit/audit.service.js';
import type { AuthUser } from '../auth/auth.types.js';
import { PrismaService } from '../database/prisma.service.js';
import type { MarkAttendanceDto } from './attendance.schemas.js';

const notFound = () => new NotFoundException({ code: 'SESSION_NOT_FOUND', message: 'Training session not found' });

// Marks count towards a certificate when the person actually attended.
export const ATTENDED = ['PRESENT', 'LATE'] as const;

@Injectable()
export class AttendanceService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  // Trainers only reach sessions they teach. 404, not 403, so other sessions are not revealed.
  private async assertAccess(sessionId: string, user: AuthUser) {
    const session = await this.prisma.trainingSession.findUnique({
      where: { id: sessionId },
      select: { id: true, status: true, assignments: { select: { trainer: { select: { userId: true } } } } },
    });
    if (!session) throw notFound();
    if (user.role === 'TRAINER' && !session.assignments.some((a) => a.trainer.userId === user.id)) throw notFound();
    return session;
  }

  async roster(sessionId: string, user: AuthUser) {
    const session = await this.assertAccess(sessionId, user);
    const enrolments = await this.prisma.enrolment.findMany({
      where: { sessionId, status: { in: ['CONFIRMED', 'COMPLETED'] } },
      orderBy: { createdAt: 'asc' },
      select: {
        id: true, reference: true, status: true,
        participant: { select: { id: true, reference: true, fullName: true, company: { select: { name: true } } } },
        attendance: { select: { status: true, note: true, markedAt: true, markedBy: { select: { fullName: true } } } },
      },
    });
    const marked = enrolments.filter((e) => e.attendance).length;
    return {
      sessionStatus: session.status,
      canMark: session.status === 'IN_PROGRESS' || session.status === 'COMPLETED',
      summary: { total: enrolments.length, marked, unmarked: enrolments.length - marked },
      items: enrolments,
    };
  }

  async mark(sessionId: string, dto: MarkAttendanceDto, user: AuthUser) {
    await this.assertAccess(sessionId, user);
    const ids = dto.records.map((r) => r.enrolmentId);
    if (new Set(ids).size !== ids.length) {
      throw new ConflictException({ code: 'DUPLICATE_RECORDS', message: 'Each participant can appear only once' });
    }
    return this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM training_sessions WHERE id = ${sessionId}::uuid FOR UPDATE`;
      const session = await tx.trainingSession.findUnique({ where: { id: sessionId } });
      if (!session) throw notFound();
      if (session.status !== 'IN_PROGRESS' && session.status !== 'COMPLETED') {
        throw new ConflictException({
          code: 'SESSION_NOT_RUNNING',
          message: 'Attendance can only be recorded once the session has started',
        });
      }
      const eligible = await tx.enrolment.findMany({
        where: { sessionId, id: { in: ids }, status: { in: ['CONFIRMED', 'COMPLETED'] } },
        select: { id: true, attendance: { select: { status: true } } },
      });
      const known = new Map(eligible.map((e) => [e.id, e.attendance?.status ?? null]));
      const unknown = ids.filter((id) => !known.has(id));
      if (unknown.length > 0) {
        throw new NotFoundException({
          code: 'ENROLMENT_NOT_ELIGIBLE',
          message: 'Some people are not confirmed attendees of this session',
          details: { enrolmentIds: unknown },
        });
      }
      let changed = 0;
      for (const r of dto.records) {
        const previous = known.get(r.enrolmentId) ?? null;
        if (previous === r.status && r.note === undefined) continue;
        await tx.attendance.upsert({
          where: { enrolmentId: r.enrolmentId },
          create: { sessionId, enrolmentId: r.enrolmentId, status: r.status, note: r.note ?? null, markedById: user.id },
          update: { status: r.status, ...(r.note !== undefined ? { note: r.note } : {}), markedById: user.id, markedAt: new Date() },
        });
        await this.audit.record(tx, {
          userId: user.id, action: previous ? 'ATTENDANCE_CORRECTED' : 'ATTENDANCE_MARKED', entity: 'Enrolment',
          entityId: r.enrolmentId, before: previous ? { status: previous } : undefined, after: { status: r.status },
        });
        changed++;
      }
      return { changed };
    });
  }
}
