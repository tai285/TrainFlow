import { Injectable } from '@nestjs/common';
import { z } from 'zod';
import type { AuthUser } from '../../auth/auth.types.js';
import { PrismaService } from '../../database/prisma.service.js';
import { FinanceService } from '../../finance/finance.service.js';
import { RequestsService } from '../../requests/requests.service.js';
import { ReportsService } from '../../reports/reports.service.js';
import { SessionsService } from '../../sessions/sessions.service.js';
import type { AssistantTool } from './assistant.types.js';

const rm = (sen: number) => `RM ${(sen / 100).toLocaleString('en-MY', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const myDate = (d: Date) => new Intl.DateTimeFormat('en-MY', { dateStyle: 'medium', timeZone: 'Asia/Kuala_Lumpur' }).format(d);
const myDateTime = (d: Date) => new Intl.DateTimeFormat('en-MY', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Kuala_Lumpur' }).format(d);
const day = (offset: number) => new Date(Date.now() + offset * 86_400_000 + 8 * 3_600_000).toISOString().slice(0, 10);

// Every tool is READ-ONLY and goes through the same services (and so the same scoping) as the screens.
// There is deliberately no tool that writes, and no tool that accepts SQL or free-form filters.
@Injectable()
export class AssistantTools {
  constructor(
    private readonly prisma: PrismaService,
    private readonly finance: FinanceService,
    private readonly sessions: SessionsService,
    private readonly requests: RequestsService,
    private readonly reports: ReportsService,
  ) {}

  all(): AssistantTool[] {
    return [
      this.overdueInvoices(), this.upcomingSessions(), this.pendingApprovals(), this.sessionSeats(),
      this.companySummary(), this.revenueSummary(), this.attendanceRate(),
    ] as AssistantTool[];
  }

  private overdueInvoices(): AssistantTool<Record<string, never>> {
    return {
      name: 'list_overdue_invoices',
      description: 'Invoices past their due date that are still unpaid',
      examples: ['Which invoices are overdue?'],
      permissions: ['invoice:read'],
      input: z.object({}).strip() as never,
      run: async () => {
        const r = await this.finance.list({ overdue: 'true', page: 1, pageSize: 10 });
        const owed = r.items.reduce((s, i) => s + i.balanceSen, 0);
        return {
          summary: r.meta.total === 0
            ? 'No invoices are overdue.'
            : `${plural(r.meta.total, 'invoice is', 'invoices are')} overdue${r.meta.total > r.items.length ? ` (showing the ${r.items.length} newest)` : ''}, ${rm(owed)} outstanding on those shown.`,
          rows: r.items.map((i) => ({ reference: i.reference, company: i.company.name, balance: rm(i.balanceSen), due: i.dueDate ? myDate(i.dueDate) : null })),
        };
      },
    };
  }

  private upcomingSessions(): AssistantTool<{ days: number }> {
    return {
      name: 'upcoming_sessions',
      description: 'Training sessions starting in the next few days',
      examples: ['What sessions are coming up this week?', 'Show sessions in the next 30 days'],
      permissions: ['session:read'],
      input: z.object({ days: z.number().int().min(1).max(90).default(14) }).strip(),
      run: async ({ days }, user: AuthUser) => {
        const r = await this.sessions.list(
          { page: 1, pageSize: 50, order: 'asc', from: new Date(), to: new Date(Date.now() + days * 86_400_000) },
          user, // trainers still only get their own sessions
        );
        const live = r.items.filter((s) => s.status !== 'CANCELLED' && s.status !== 'COMPLETED');
        return {
          summary: live.length === 0 ? `No sessions start in the next ${plural(days, 'day')}.` : `${plural(live.length, 'session')} start in the next ${plural(days, 'day')}.`,
          rows: live.slice(0, 10).map((s) => ({ reference: s.reference, course: s.course.name, starts: myDateTime(s.startsAt), status: s.status, seatsLeft: s.seatsLeft })),
        };
      },
    };
  }

  private pendingApprovals(): AssistantTool<Record<string, never>> {
    return {
      name: 'pending_approvals',
      description: 'Training requests waiting for your decision',
      examples: ['What is waiting for my approval?'],
      permissions: ['approval:read'],
      input: z.object({}).strip() as never,
      run: async (_i, user: AuthUser) => {
        const { items } = await this.requests.pendingFor(user);
        return {
          summary: items.length === 0 ? 'Nothing is waiting for your decision.' : `${plural(items.length, 'request is', 'requests are')} waiting for your decision.`,
          rows: items.slice(0, 10).map((r) => ({ reference: r.reference, company: r.company.name, topic: r.topic, step: r.currentStep?.name ?? null })),
        };
      },
    };
  }

  private sessionSeats(): AssistantTool<{ reference: string }> {
    return {
      name: 'session_seats',
      description: 'Seats taken, seats left and waitlist for one session',
      examples: ['Is SES-001450 full?'],
      permissions: ['session:read'],
      input: z.object({ reference: z.string().regex(/^SES-\d{4,}$/) }).strip(),
      run: async ({ reference }, user: AuthUser) => {
        const r = await this.sessions.list({ page: 1, pageSize: 5, order: 'asc', search: reference }, user);
        const s = r.items.find((x) => x.reference === reference);
        if (!s) return { summary: `I could not find a session ${reference} that you can see.` };
        return {
          summary: `${reference} (${s.course.name}): ${s.seatsTaken} of ${s.capacity} seats taken, ${plural(s.seatsLeft, 'seat')} left${s.waitlisted > 0 ? `, ${s.waitlisted} on the waitlist` : ''}${s.isFull ? '. It is full.' : '.'}`,
        };
      },
    };
  }

  private companySummary(): AssistantTool<{ name: string }> {
    return {
      name: 'company_summary',
      description: 'Contacts, participants, requests and (if you may see finance) open balance for one company',
      examples: ['Tell me about Aurora Logistics Sdn Bhd'],
      permissions: ['company:read'],
      input: z.object({ name: z.string().trim().min(2).max(200) }).strip(),
      run: async ({ name }, user: AuthUser) => {
        const matches = await this.prisma.company.findMany({ where: { name: { contains: name, mode: 'insensitive' } }, select: { id: true, name: true, reference: true, status: true }, take: 3 });
        if (matches.length === 0) return { summary: `I could not find a company matching "${name}".` };
        if (matches.length > 1) return { summary: 'More than one company matches. Which did you mean?', rows: matches.map((m) => ({ reference: m.reference, name: m.name })) };
        const c = matches[0];
        const [contacts, participants, requests] = await Promise.all([
          this.prisma.companyContact.count({ where: { companyId: c.id } }),
          this.prisma.participant.count({ where: { companyId: c.id } }),
          this.prisma.trainingRequest.count({ where: { companyId: c.id } }),
        ]);
        let balance = '';
        if (user.permissions.includes('invoice:read')) {
          const a = await this.prisma.invoice.aggregate({ where: { companyId: c.id, status: { in: ['ISSUED', 'PARTIALLY_PAID'] } }, _sum: { totalSen: true, paidSen: true } });
          balance = ` Open balance: ${rm((a._sum.totalSen ?? 0) - (a._sum.paidSen ?? 0))}.`;
        }
        return { summary: `${c.name} (${c.reference}, ${c.status.toLowerCase()}): ${plural(contacts, 'contact')}, ${plural(participants, 'participant')}, ${plural(requests, 'training request')}.${balance}` };
      },
    };
  }

  private revenueSummary(): AssistantTool<{ days: number }> {
    return {
      name: 'revenue_summary',
      description: 'Invoiced, received and outstanding amounts for a recent period',
      examples: ['How much have we invoiced this month?'],
      permissions: ['report:finance'],
      input: z.object({ days: z.number().int().min(1).max(366).default(30) }).strip(),
      run: async ({ days }) => {
        const f = await this.reports.finance({ from: day(-days), to: day(0) });
        return { summary: `Last ${plural(days, 'day')}: invoiced ${rm(f.invoicedSen)} (${plural(f.invoiceCount, 'invoice')}), received ${rm(f.receivedSen)}. Outstanding on those invoices: ${rm(f.outstandingSen)}, of which ${rm(f.overdueSen)} is overdue.` };
      },
    };
  }

  private attendanceRate(): AssistantTool<Record<string, never>> {
    return {
      name: 'attendance_rate',
      description: 'Overall attendance rate and certificates issued',
      examples: ['What is our attendance rate?'],
      permissions: ['report:operations'],
      input: z.object({}).strip() as never,
      run: async () => {
        const o = await this.reports.operations({});
        return { summary: o.attendanceRate === null ? 'No attendance has been recorded yet.' : `Attendance rate is ${o.attendanceRate}% (present or late), and ${plural(o.certificatesIssued, 'certificate')} issued.` };
      },
    };
  }
}
