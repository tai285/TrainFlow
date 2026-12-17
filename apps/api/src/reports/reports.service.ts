import { Injectable } from '@nestjs/common';
import { PrismaService } from '../database/prisma.service.js';
import { toCsv } from './csv.js';
import type { RangeQuery } from './reports.schemas.js';

const day = (d: string) => new Date(`${d}T00:00:00.000Z`);
const dayEnd = (d: string) => new Date(`${d}T23:59:59.999Z`);
const todayMy = () => new Date(Date.now() + 8 * 3_600_000).toISOString().slice(0, 10);
const range = (q: RangeQuery) => (q.from || q.to ? { ...(q.from ? { gte: day(q.from) } : {}), ...(q.to ? { lte: dayEnd(q.to) } : {}) } : undefined);

@Injectable()
export class ReportsService {
  constructor(private readonly prisma: PrismaService) {}

  async operations(q: RangeQuery) {
    const startsAt = range(q);
    const sessionWhere = startsAt ? { startsAt } : {};
    const createdAt = range(q);
    const [sessions, enrolments, attendance, requests, certificates] = await Promise.all([
      this.prisma.trainingSession.groupBy({ by: ['status'], where: sessionWhere, _count: { _all: true } }),
      this.prisma.enrolment.groupBy({ by: ['status'], where: { session: sessionWhere }, _count: { _all: true } }),
      this.prisma.attendance.groupBy({ by: ['status'], where: { session: sessionWhere }, _count: { _all: true } }),
      this.prisma.trainingRequest.groupBy({ by: ['status'], where: createdAt ? { createdAt } : {}, _count: { _all: true } }),
      this.prisma.certificate.count({ where: { status: 'ISSUED', session: sessionWhere } }),
    ]);
    const tally = <T extends { status: string; _count: { _all: number } }>(rows: T[]) =>
      Object.fromEntries(rows.map((r) => [r.status, r._count._all]));
    const att = tally(attendance);
    const attended = (att.PRESENT ?? 0) + (att.LATE ?? 0);
    const marked = Object.values(att).reduce((a, b) => a + b, 0);
    return {
      range: { from: q.from ?? null, to: q.to ?? null },
      sessionsByStatus: tally(sessions),
      enrolmentsByStatus: tally(enrolments),
      attendanceByStatus: att,
      // Present or late, as a share of everyone whose attendance was marked. Null until something is marked.
      attendanceRate: marked === 0 ? null : Math.round((attended / marked) * 1000) / 10,
      requestsByStatus: tally(requests),
      certificatesIssued: certificates,
    };
  }

  async finance(q: RangeQuery) {
    const issuedAt = range(q);
    const counted = { status: { in: ['ISSUED', 'PARTIALLY_PAID', 'PAID'] as ('ISSUED' | 'PARTIALLY_PAID' | 'PAID')[] }, ...(issuedAt ? { issuedAt } : {}) };
    const open = { ...counted, status: { in: ['ISSUED', 'PARTIALLY_PAID'] as ('ISSUED' | 'PARTIALLY_PAID')[] } };
    const late = { ...open, dueDate: { lt: day(todayMy()) } };
    const paidOn = range(q);
    const [issued, openAgg, lateAgg, received, perCompany] = await Promise.all([
      this.prisma.invoice.aggregate({ where: counted, _sum: { totalSen: true, paidSen: true }, _count: { _all: true } }),
      this.prisma.invoice.aggregate({ where: open, _sum: { totalSen: true, paidSen: true }, _count: { _all: true } }),
      this.prisma.invoice.aggregate({ where: late, _sum: { totalSen: true, paidSen: true }, _count: { _all: true } }),
      this.prisma.payment.aggregate({ where: { status: 'RECORDED', ...(paidOn ? { paidOn } : {}) }, _sum: { amountSen: true }, _count: { _all: true } }),
      this.prisma.invoice.groupBy({ by: ['companyId'], where: open, _sum: { totalSen: true, paidSen: true } }),
    ]);
    const owed = (a: { _sum: { totalSen: number | null; paidSen: number | null } }) => (a._sum.totalSen ?? 0) - (a._sum.paidSen ?? 0);
    const companies = await this.prisma.company.findMany({
      where: { id: { in: perCompany.map((c) => c.companyId) } },
      select: { id: true, name: true, reference: true },
    });
    const byCompany = perCompany
      .map((c) => {
        const co = companies.find((x) => x.id === c.companyId);
        return { companyId: c.companyId, name: co?.name ?? '', reference: co?.reference ?? '', outstandingSen: owed(c) };
      })
      .filter((c) => c.outstandingSen > 0)
      .sort((a, b) => b.outstandingSen - a.outstandingSen)
      .slice(0, 10);
    return {
      range: { from: q.from ?? null, to: q.to ?? null },
      invoicedSen: issued._sum.totalSen ?? 0,
      invoiceCount: issued._count._all,
      receivedSen: received._sum.amountSen ?? 0,
      paymentCount: received._count._all,
      outstandingSen: owed(openAgg),
      openInvoices: openAgg._count._all,
      overdueSen: owed(lateAgg),
      overdueInvoices: lateAgg._count._all,
      topOutstandingCompanies: byCompany,
    };
  }

  async sessionsCsv(q: RangeQuery) {
    const startsAt = range(q);
    const rows = await this.prisma.trainingSession.findMany({
      where: startsAt ? { startsAt } : {},
      orderBy: { startsAt: 'asc' },
      include: {
        course: { select: { name: true } },
        company: { select: { name: true } },
        enrolments: { select: { status: true } },
      },
    });
    return toCsv(
      ['Reference', 'Course', 'Company', 'Starts (UTC)', 'Ends (UTC)', 'Status', 'Capacity', 'Confirmed or completed', 'Waitlisted'],
      rows.map((s) => [
        s.reference, s.course.name, s.company?.name ?? '', s.startsAt, s.endsAt, s.status, s.capacity,
        s.enrolments.filter((e) => e.status === 'CONFIRMED' || e.status === 'COMPLETED').length,
        s.enrolments.filter((e) => e.status === 'WAITLISTED').length,
      ]),
    );
  }

  async invoicesCsv(q: RangeQuery) {
    const createdAt = range(q);
    const rows = await this.prisma.invoice.findMany({
      where: createdAt ? { createdAt } : {},
      orderBy: { createdAt: 'asc' },
      include: { company: { select: { name: true } } },
    });
    const rm = (sen: number) => (sen / 100).toFixed(2);
    return toCsv(
      ['Reference', 'Company', 'Status', 'Issued (UTC)', 'Due date', 'Subtotal (RM)', 'Tax (RM)', 'Total (RM)', 'Paid (RM)', 'Balance (RM)'],
      rows.map((i) => [
        i.reference, i.company.name, i.status, i.issuedAt, i.dueDate?.toISOString().slice(0, 10) ?? '',
        rm(i.subtotalSen), rm(i.taxSen), rm(i.totalSen), rm(i.paidSen), rm(i.totalSen - i.paidSen),
      ]),
    );
  }
}
