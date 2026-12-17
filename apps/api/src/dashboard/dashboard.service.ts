import { Injectable } from '@nestjs/common';
import type { AuthUser } from '../auth/auth.types.js';
import { PrismaService } from '../database/prisma.service.js';
import { RequestsService } from '../requests/requests.service.js';

const todayMy = () => new Date(Date.now() + 8 * 3_600_000).toISOString().slice(0, 10);

// Role-aware summary. A section is only computed (and returned) when the caller holds its permission,
// so the dashboard can never reveal more than the underlying list endpoints would.
@Injectable()
export class DashboardService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly requests: RequestsService,
  ) {}

  async get(user: AuthUser) {
    const has = (p: string) => user.permissions.includes(p);
    // Trainers only ever see sessions they teach.
    const mine = user.role === 'TRAINER' ? { assignments: { some: { trainer: { userId: user.id } } } } : {};
    const out: {
      upcomingSessions?: { total: number; items: unknown[] };
      pendingApprovals?: { total: number; items: unknown[] };
      outstandingPayments?: { outstandingSen: number; openInvoices: number; overdueSen: number; overdueInvoices: number };
      attendanceToRecord?: { total: number; items: unknown[] };
    } = {};

    if (has('session:read')) {
      const where = { status: { in: ['OPEN', 'IN_PROGRESS'] as ('OPEN' | 'IN_PROGRESS')[] }, endsAt: { gte: new Date() }, ...mine };
      const [total, rows] = await Promise.all([
        this.prisma.trainingSession.count({ where }),
        this.prisma.trainingSession.findMany({
          where,
          orderBy: { startsAt: 'asc' },
          take: 5,
          select: { id: true, reference: true, startsAt: true, status: true, course: { select: { name: true } } },
        }),
      ]);
      out.upcomingSessions = {
        total,
        items: rows.map((s) => ({ id: s.id, reference: s.reference, startsAt: s.startsAt, status: s.status, courseName: s.course.name })),
      };
    }

    if (has('approval:read')) {
      const { items } = await this.requests.pendingFor(user);
      out.pendingApprovals = {
        total: items.length,
        items: items.slice(0, 5).map((r) => ({ id: r.id, reference: r.reference, topic: r.topic, companyName: r.company.name })),
      };
    }

    if (has('invoice:read')) {
      const open = { status: { in: ['ISSUED', 'PARTIALLY_PAID'] as ('ISSUED' | 'PARTIALLY_PAID')[] } };
      const overdue = { ...open, dueDate: { lt: new Date(`${todayMy()}T00:00:00.000Z`) } };
      const [all, late] = await Promise.all([
        this.prisma.invoice.aggregate({ where: open, _sum: { totalSen: true, paidSen: true }, _count: { _all: true } }),
        this.prisma.invoice.aggregate({ where: overdue, _sum: { totalSen: true, paidSen: true }, _count: { _all: true } }),
      ]);
      const owed = (a: typeof all) => (a._sum.totalSen ?? 0) - (a._sum.paidSen ?? 0);
      out.outstandingPayments = {
        outstandingSen: owed(all),
        openInvoices: all._count._all,
        overdueSen: owed(late),
        overdueInvoices: late._count._all,
      };
    }

    if (has('attendance:write')) {
      const where = { status: 'IN_PROGRESS' as const, enrolments: { some: { status: 'CONFIRMED' as const, attendance: { is: null } } }, ...mine };
      const [total, rows] = await Promise.all([
        this.prisma.trainingSession.count({ where }),
        this.prisma.trainingSession.findMany({
          where,
          orderBy: { startsAt: 'asc' },
          take: 5,
          select: { id: true, reference: true, course: { select: { name: true } } },
        }),
      ]);
      out.attendanceToRecord = { total, items: rows.map((s) => ({ id: s.id, reference: s.reference, courseName: s.course.name })) };
    }
    return out;
  }
}
