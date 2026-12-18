import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { AuditService } from '../audit/audit.service.js';
import type { AuthUser } from '../auth/auth.types.js';
import { uniqueViolation } from '../common/db-errors.js';
import { pageMeta } from '../common/pagination.js';
import { nextReference } from '../common/reference.js';
import { PrismaService } from '../database/prisma.service.js';
import type { Course, Prisma } from '../generated/client.js';
import type {
  CategoryDto,
  CreateCourseDto,
  ListCoursesQuery,
  UpdateCourseDto,
} from './courses.schemas.js';

const snapshot = (c: Course) => ({
  reference: c.reference,
  code: c.code,
  name: c.name,
  categoryId: c.categoryId,
  durationDays: c.durationDays,
  feeSen: c.feeSen,
  minParticipants: c.minParticipants,
  maxParticipants: c.maxParticipants,
  status: c.status,
});

const notFound = () => new NotFoundException({ code: 'COURSE_NOT_FOUND', message: 'Course not found' });
const archived = () =>
  new ConflictException({ code: 'COURSE_ARCHIVED', message: 'This course is archived. Restore it first.' });
const limits = () =>
  new ConflictException({
    code: 'INVALID_PARTICIPANT_LIMITS',
    message: 'Maximum participants must be at least the minimum',
  });

@Injectable()
export class CoursesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  async list(q: ListCoursesQuery) {
    const where: Prisma.CourseWhereInput = {
      ...(q.status ? { status: q.status } : {}),
      ...(q.categoryId ? { categoryId: q.categoryId } : {}),
      ...(q.search
        ? {
            OR: [
              { name: { contains: q.search, mode: 'insensitive' } },
              { code: { contains: q.search, mode: 'insensitive' } },
              { reference: { contains: q.search, mode: 'insensitive' } },
            ],
          }
        : {}),
    };
    const [items, total] = await Promise.all([
      this.prisma.course.findMany({
        where,
        include: { category: { select: { id: true, name: true } } },
        orderBy: { [q.sort]: q.order },
        skip: (q.page - 1) * q.pageSize,
        take: q.pageSize,
      }),
      this.prisma.course.count({ where }),
    ]);
    return { items, meta: pageMeta(q.page, q.pageSize, total) };
  }

  async get(id: string) {
    const course = await this.prisma.course.findUnique({
      where: { id },
      include: {
        category: true,
        sessions: { orderBy: { startsAt: 'desc' }, take: 20, select: { id: true, reference: true, startsAt: true, endsAt: true, status: true, capacity: true } },
      },
    });
    if (!course) throw notFound();
    return course;
  }

  async create(dto: CreateCourseDto, user: AuthUser) {
    if (dto.maxParticipants < dto.minParticipants) throw limits();
    try {
      return await this.prisma.$transaction(async (tx) => {
        const category = await tx.courseCategory.findUnique({ where: { id: dto.categoryId } });
        if (!category) {
          throw new NotFoundException({ code: 'CATEGORY_NOT_FOUND', message: 'Course category not found' });
        }
        const course = await tx.course.create({
          data: {
            reference: await nextReference(tx, 'CRS'),
            code: dto.code,
            name: dto.name,
            categoryId: dto.categoryId,
            description: dto.description ?? null,
            objectives: dto.objectives ?? null,
            durationDays: dto.durationDays,
            feeSen: dto.feeSen,
            minParticipants: dto.minParticipants,
            maxParticipants: dto.maxParticipants,
          },
        });
        await this.audit.record(tx, {
          userId: user.id, action: 'CREATE', entity: 'Course', entityId: course.id, after: snapshot(course),
        });
        return course;
      });
    } catch (e) {
      throw uniqueViolation(e, 'COURSE_CODE_TAKEN', 'Another course already uses this code');
    }
  }

  async update(id: string, dto: UpdateCourseDto, user: AuthUser) {
    try {
      return await this.prisma.$transaction(async (tx) => {
        const before = await tx.course.findUnique({ where: { id } });
        if (!before) throw notFound();
        if (before.status === 'ARCHIVED') throw archived();

        const min = dto.minParticipants ?? before.minParticipants;
        const max = dto.maxParticipants ?? before.maxParticipants;
        if (max < min) throw limits();

        const after = await tx.course.update({
          where: { id },
          data: {
            ...(dto.code !== undefined ? { code: dto.code } : {}),
            ...(dto.name !== undefined ? { name: dto.name } : {}),
            ...(dto.categoryId !== undefined ? { categoryId: dto.categoryId } : {}),
            ...(dto.description !== undefined ? { description: dto.description } : {}),
            ...(dto.objectives !== undefined ? { objectives: dto.objectives } : {}),
            ...(dto.durationDays !== undefined ? { durationDays: dto.durationDays } : {}),
            ...(dto.feeSen !== undefined ? { feeSen: dto.feeSen } : {}),
            minParticipants: min,
            maxParticipants: max,
          },
        });
        await this.audit.record(tx, {
          userId: user.id, action: 'UPDATE', entity: 'Course', entityId: id,
          before: snapshot(before), after: snapshot(after),
        });
        return after;
      });
    } catch (e) {
      throw uniqueViolation(e, 'COURSE_CODE_TAKEN', 'Another course already uses this code');
    }
  }

  // Courses with sessions are history: archive, never delete.
  archive(id: string, user: AuthUser) {
    return this.setStatus(id, user, 'ARCHIVED');
  }
  restore(id: string, user: AuthUser) {
    return this.setStatus(id, user, 'ACTIVE');
  }

  private setStatus(id: string, user: AuthUser, status: 'ACTIVE' | 'ARCHIVED') {
    return this.prisma.$transaction(async (tx) => {
      const before = await tx.course.findUnique({ where: { id } });
      if (!before) throw notFound();
      if (before.status === status) {
        throw new ConflictException({
          code: status === 'ARCHIVED' ? 'ALREADY_ARCHIVED' : 'ALREADY_ACTIVE',
          message: status === 'ARCHIVED' ? 'Course is already archived' : 'Course is already active',
        });
      }
      const after = await tx.course.update({
        where: { id },
        data: { status, archivedAt: status === 'ARCHIVED' ? new Date() : null },
      });
      await this.audit.record(tx, {
        userId: user.id,
        action: status === 'ARCHIVED' ? 'ARCHIVE' : 'RESTORE',
        entity: 'Course', entityId: id, before: snapshot(before), after: snapshot(after),
      });
      return after;
    });
  }

  // ----- categories -----

  listCategories() {
    return this.prisma.courseCategory.findMany({ orderBy: { name: 'asc' } });
  }

  async createCategory(dto: CategoryDto, user: AuthUser) {
    try {
      return await this.prisma.$transaction(async (tx) => {
        const cat = await tx.courseCategory.create({
          data: { name: dto.name, description: dto.description ?? null },
        });
        await this.audit.record(tx, {
          userId: user.id, action: 'CREATE', entity: 'CourseCategory', entityId: cat.id, after: { name: cat.name },
        });
        return cat;
      });
    } catch (e) {
      throw uniqueViolation(e, 'CATEGORY_NAME_TAKEN', 'A category with this name already exists');
    }
  }

  // Used by the sessions module: only active courses can be scheduled.
  async getSchedulable(id: string) {
    const course = await this.prisma.course.findUnique({ where: { id } });
    if (!course) throw notFound();
    if (course.status === 'ARCHIVED') throw archived();
    return course;
  }
}
