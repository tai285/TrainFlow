import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { AuditService } from '../audit/audit.service.js';
import type { AuthUser } from '../auth/auth.types.js';
import { uniqueViolation } from '../common/db-errors.js';
import { pageMeta } from '../common/pagination.js';
import { nextReference } from '../common/reference.js';
import { PrismaService } from '../database/prisma.service.js';
import type { Prisma, Trainer } from '../generated/client.js';
import type {
  AvailabilityQuery,
  CreateTrainerDto,
  ListTrainersQuery,
  ScheduleQuery,
  UnavailabilityDto,
  UpdateTrainerDto,
} from './trainers.schemas.js';

type Db = Prisma.TransactionClient;

const snapshot = (t: Trainer) => ({
  reference: t.reference,
  fullName: t.fullName,
  email: t.email,
  phone: t.phone,
  expertise: t.expertise,
  dailyRateSen: t.dailyRateSen,
  status: t.status,
});

const notFound = () => new NotFoundException({ code: 'TRAINER_NOT_FOUND', message: 'Trainer not found' });

// Business dates (leave days) are Malaysia local dates (UTC+8); sessions are stored in UTC.
const MY_OFFSET_MS = 8 * 60 * 60 * 1000;
export const toMalaysiaDate = (d: Date) => new Date(d.getTime() + MY_OFFSET_MS).toISOString().slice(0, 10);

export interface TrainerConflicts {
  sessions: { id: string; reference: string; startsAt: Date; endsAt: Date }[];
  unavailable: { id: string; startsOn: Date; endsOn: Date; reason: string | null }[];
}

@Injectable()
export class TrainersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  async list(q: ListTrainersQuery) {
    const where: Prisma.TrainerWhereInput = {
      ...(q.status ? { status: q.status } : {}),
      ...(q.search
        ? {
            OR: [
              { fullName: { contains: q.search, mode: 'insensitive' } },
              { email: { contains: q.search, mode: 'insensitive' } },
              { reference: { contains: q.search, mode: 'insensitive' } },
              { expertise: { has: q.search } },
            ],
          }
        : {}),
    };
    const [items, total] = await Promise.all([
      this.prisma.trainer.findMany({
        where, orderBy: { fullName: 'asc' }, skip: (q.page - 1) * q.pageSize, take: q.pageSize,
      }),
      this.prisma.trainer.count({ where }),
    ]);
    return { items, meta: pageMeta(q.page, q.pageSize, total) };
  }

  async get(id: string) {
    const t = await this.prisma.trainer.findUnique({
      where: { id },
      include: { unavailability: { orderBy: { startsOn: 'asc' } } },
    });
    if (!t) throw notFound();
    return t;
  }

  async create(dto: CreateTrainerDto, user: AuthUser) {
    try {
      return await this.prisma.$transaction(async (tx) => {
        const t = await tx.trainer.create({
          data: {
            reference: await nextReference(tx, 'TRN'),
            fullName: dto.fullName,
            email: dto.email,
            phone: dto.phone ?? null,
            expertise: dto.expertise,
            qualifications: dto.qualifications ?? null,
            dailyRateSen: dto.dailyRateSen,
          },
        });
        await this.audit.record(tx, {
          userId: user.id, action: 'CREATE', entity: 'Trainer', entityId: t.id, after: snapshot(t),
        });
        return t;
      });
    } catch (e) {
      throw uniqueViolation(e, 'TRAINER_EMAIL_TAKEN', 'A trainer with this email already exists');
    }
  }

  async update(id: string, dto: UpdateTrainerDto, user: AuthUser) {
    try {
      return await this.prisma.$transaction(async (tx) => {
        const before = await tx.trainer.findUnique({ where: { id } });
        if (!before) throw notFound();
        const after = await tx.trainer.update({
          where: { id },
          data: {
            ...(dto.fullName !== undefined ? { fullName: dto.fullName } : {}),
            ...(dto.email !== undefined ? { email: dto.email } : {}),
            ...(dto.phone !== undefined ? { phone: dto.phone } : {}),
            ...(dto.expertise !== undefined ? { expertise: dto.expertise } : {}),
            ...(dto.qualifications !== undefined ? { qualifications: dto.qualifications } : {}),
            ...(dto.dailyRateSen !== undefined ? { dailyRateSen: dto.dailyRateSen } : {}),
            ...(dto.status !== undefined ? { status: dto.status } : {}),
          },
        });
        await this.audit.record(tx, {
          userId: user.id, action: 'UPDATE', entity: 'Trainer', entityId: id,
          before: snapshot(before), after: snapshot(after),
        });
        return after;
      });
    } catch (e) {
      throw uniqueViolation(e, 'TRAINER_EMAIL_TAKEN', 'A trainer with this email already exists');
    }
  }

  // ----- availability -----

  async addUnavailability(trainerId: string, dto: UnavailabilityDto, user: AuthUser) {
    return this.prisma.$transaction(async (tx) => {
      if (!(await tx.trainer.findUnique({ where: { id: trainerId }, select: { id: true } }))) throw notFound();
      await this.lock(tx, trainerId);

      // Cannot declare leave over a day the trainer is already booked to teach.
      const booked = await tx.trainerAssignment.findMany({
        where: {
          trainerId,
          session: { status: { not: 'CANCELLED' } },
        },
        select: { session: { select: { id: true, reference: true, startsAt: true, endsAt: true } } },
      });
      const clash = booked
        .map((b) => b.session)
        .filter((s) => toMalaysiaDate(s.startsAt) <= dto.endsOn && toMalaysiaDate(s.endsAt) >= dto.startsOn);
      if (clash.length > 0) {
        throw new ConflictException({
          code: 'TRAINER_HAS_SESSIONS',
          message: `Trainer is already assigned to ${clash.map((c) => c.reference).join(', ')} in this period`,
          details: clash,
        });
      }

      const row = await tx.trainerUnavailability.create({
        data: {
          trainerId,
          startsOn: new Date(dto.startsOn),
          endsOn: new Date(dto.endsOn),
          reason: dto.reason ?? null,
        },
      });
      await this.audit.record(tx, {
        userId: user.id, action: 'UNAVAILABILITY_ADDED', entity: 'Trainer', entityId: trainerId,
        after: { startsOn: dto.startsOn, endsOn: dto.endsOn, reason: dto.reason ?? null },
      });
      return row;
    });
  }

  async removeUnavailability(trainerId: string, id: string, user: AuthUser) {
    return this.prisma.$transaction(async (tx) => {
      const row = await tx.trainerUnavailability.findFirst({ where: { id, trainerId } });
      if (!row) {
        throw new NotFoundException({ code: 'UNAVAILABILITY_NOT_FOUND', message: 'Unavailability period not found' });
      }
      await tx.trainerUnavailability.delete({ where: { id } });
      await this.audit.record(tx, {
        userId: user.id, action: 'UNAVAILABILITY_REMOVED', entity: 'Trainer', entityId: trainerId,
        before: { startsOn: row.startsOn.toISOString().slice(0, 10), endsOn: row.endsOn.toISOString().slice(0, 10) },
      });
      return { removed: true };
    });
  }

  // ----- scheduling -----

  async schedule(trainerId: string, q: ScheduleQuery) {
    await this.get(trainerId);
    const assignments = await this.prisma.trainerAssignment.findMany({
      where: {
        trainerId,
        session: {
          status: { not: 'CANCELLED' },
          ...(q.from ? { endsAt: { gte: q.from } } : {}),
          ...(q.to ? { startsAt: { lte: q.to } } : {}),
        },
      },
      orderBy: { session: { startsAt: 'asc' } },
      select: {
        feeSen: true,
        session: {
          select: {
            id: true, reference: true, startsAt: true, endsAt: true, status: true,
            course: { select: { name: true, code: true } },
          },
        },
      },
    });
    return { workloadSessions: assignments.length, assignments };
  }

  // Active trainers with no clash for the given window.
  async findAvailable(q: AvailabilityQuery) {
    const trainers = await this.prisma.trainer.findMany({ where: { status: 'ACTIVE' }, orderBy: { fullName: 'asc' } });
    const free: Trainer[] = [];
    for (const t of trainers) {
      const c = await this.findConflicts(this.prisma, t.id, q.startsAt, q.endsAt);
      if (c.sessions.length === 0 && c.unavailable.length === 0) free.push(t);
    }
    return free;
  }

  // Serialises scheduling decisions per trainer, so two concurrent assignments of the same
  // trainer cannot both pass the check. Released automatically when the transaction ends.
  async lock(tx: Db, trainerId: string) {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${trainerId}, 0))`;
  }

  // Overlap rule: A overlaps B when A.start < B.end AND A.end > B.start.
  // Back-to-back sessions (one ends exactly when the next starts) do NOT conflict.
  async findConflicts(
    db: Db | PrismaService,
    trainerId: string,
    startsAt: Date,
    endsAt: Date,
    excludeSessionId?: string,
  ): Promise<TrainerConflicts> {
    const sessions = await db.trainerAssignment.findMany({
      where: {
        trainerId,
        session: {
          status: { not: 'CANCELLED' },
          startsAt: { lt: endsAt },
          endsAt: { gt: startsAt },
          ...(excludeSessionId ? { id: { not: excludeSessionId } } : {}),
        },
      },
      select: { session: { select: { id: true, reference: true, startsAt: true, endsAt: true } } },
    });
    const unavailable = await db.trainerUnavailability.findMany({
      where: {
        trainerId,
        startsOn: { lte: new Date(toMalaysiaDate(endsAt)) },
        endsOn: { gte: new Date(toMalaysiaDate(startsAt)) },
      },
      select: { id: true, startsOn: true, endsOn: true, reason: true },
    });
    return { sessions: sessions.map((s) => s.session), unavailable };
  }
}
