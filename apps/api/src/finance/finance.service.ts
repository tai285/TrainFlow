import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { AuditService } from '../audit/audit.service.js';
import type { AuthUser } from '../auth/auth.types.js';
import { pageMeta } from '../common/pagination.js';
import { nextReference } from '../common/reference.js';
import { PrismaService } from '../database/prisma.service.js';
import type { Invoice, InvoiceStatus, Prisma } from '../generated/client.js';
import { renderInvoicePdf } from './invoice-pdf.js';
import {
  MAX_TOTAL_SEN,
  type CreateInvoiceDto,
  type LineDto,
  type ListInvoicesQuery,
  type ReasonDto,
  type RecordPaymentDto,
  type UpdateInvoiceDto,
} from './finance.schemas.js';

type Db = Prisma.TransactionClient;

const invoiceNotFound = () => new NotFoundException({ code: 'INVOICE_NOT_FOUND', message: 'Invoice not found' });
const paymentNotFound = () => new NotFoundException({ code: 'PAYMENT_NOT_FOUND', message: 'Payment not found' });
const invalid = (message: string, path?: string) =>
  new BadRequestException({ code: 'VALIDATION_ERROR', message, details: [{ path: path ?? '', message }] });

// Malaysia is UTC+8 with no daylight saving, so "today" is a fixed offset from UTC.
const todayMy = () => new Date(Date.now() + 8 * 3_600_000).toISOString().slice(0, 10);
const addDays = (isoDay: string, days: number) => new Date(new Date(`${isoDay}T00:00:00.000Z`).getTime() + days * 86_400_000);

// Pure money maths, exported for unit tests.
export function computeTotals(lines: LineDto[], taxRateBp: number) {
  const subtotalSen = lines.reduce((n, l) => n + l.quantity * l.unitPriceSen, 0);
  const taxSen = Math.round((subtotalSen * taxRateBp) / 10_000);
  return { subtotalSen, taxSen, totalSen: subtotalSen + taxSen };
}

export function statusAfterPayment(totalSen: number, paidSen: number): InvoiceStatus {
  if (paidSen <= 0) return 'ISSUED';
  return paidSen >= totalSen ? 'PAID' : 'PARTIALLY_PAID';
}

const view = (i: Invoice) => {
  const open = i.status === 'ISSUED' || i.status === 'PARTIALLY_PAID';
  return {
    ...i,
    balanceSen: i.status === 'VOID' || i.status === 'DRAFT' ? 0 : i.totalSen - i.paidSen,
    isOverdue: open && !!i.dueDate && i.dueDate.toISOString().slice(0, 10) < todayMy(),
  };
};

const snapshot = (i: Invoice) => ({
  reference: i.reference, status: i.status, totalSen: i.totalSen, paidSen: i.paidSen, taxRateBp: i.taxRateBp,
});

@Injectable()
export class FinanceService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  private lock(tx: Db, invoiceId: string) {
    return tx.$queryRaw`SELECT id FROM invoices WHERE id = ${invoiceId}::uuid FOR UPDATE`;
  }

  private checked(lines: LineDto[], taxRateBp: number) {
    if (lines.length === 0) throw invalid('Add at least one line', 'lines');
    const totals = computeTotals(lines, taxRateBp);
    if (totals.totalSen > MAX_TOTAL_SEN) throw invalid('Invoice total is too large', 'lines');
    return totals;
  }

  private async linesFromSession(tx: Db, sessionId: string, companyId: string): Promise<LineDto[]> {
    const session = await tx.trainingSession.findUnique({ where: { id: sessionId }, include: { course: true } });
    if (!session) throw new NotFoundException({ code: 'SESSION_NOT_FOUND', message: 'Training session not found' });
    const people = await tx.enrolment.count({
      where: { sessionId, status: { in: ['CONFIRMED', 'COMPLETED'] }, participant: { companyId } },
    });
    if (people === 0) {
      throw new ConflictException({
        code: 'NO_BILLABLE_ENROLMENTS',
        message: 'This company has no confirmed participants in that session',
      });
    }
    return [{ description: `${session.course.name} (${session.reference})`, quantity: people, unitPriceSen: session.course.feeSen }];
  }

  async create(dto: CreateInvoiceDto, user: AuthUser) {
    const id = await this.prisma.$transaction(async (tx) => {
      const company = await tx.company.findUnique({ where: { id: dto.companyId } });
      if (!company) throw new NotFoundException({ code: 'COMPANY_NOT_FOUND', message: 'Company not found' });
      if (company.status === 'ARCHIVED') {
        throw new ConflictException({ code: 'COMPANY_ARCHIVED', message: 'Archived companies cannot be invoiced' });
      }
      const lines = dto.lines?.length ? dto.lines : dto.sessionId ? await this.linesFromSession(tx, dto.sessionId, dto.companyId) : [];
      const totals = this.checked(lines, dto.taxRateBp);

      const invoice = await tx.invoice.create({
        data: {
          reference: await nextReference(tx, 'INV'),
          companyId: dto.companyId,
          sessionId: dto.sessionId ?? null,
          taxRateBp: dto.taxRateBp,
          ...totals,
          dueDate: addDays(todayMy(), dto.dueInDays),
          notes: dto.notes ?? null,
          createdById: user.id,
          lines: {
            create: lines.map((l, i) => ({ position: i + 1, ...l, amountSen: l.quantity * l.unitPriceSen })),
          },
        },
      });
      await this.audit.record(tx, { userId: user.id, action: 'CREATE', entity: 'Invoice', entityId: invoice.id, after: snapshot(invoice) });
      return invoice.id;
    });
    return this.get(id);
  }

  async update(id: string, dto: UpdateInvoiceDto, user: AuthUser) {
    await this.prisma.$transaction(async (tx) => {
      await this.lock(tx, id);
      const before = await tx.invoice.findUnique({ where: { id }, include: { lines: true } });
      if (!before) throw invoiceNotFound();
      if (before.status !== 'DRAFT') {
        throw new ConflictException({ code: 'INVOICE_NOT_DRAFT', message: 'Only draft invoices can be edited' });
      }
      const taxRateBp = dto.taxRateBp ?? before.taxRateBp;
      const lines: LineDto[] = dto.lines ?? before.lines.map((l) => ({ description: l.description, quantity: l.quantity, unitPriceSen: l.unitPriceSen }));
      const totals = this.checked(lines, taxRateBp);
      if (dto.lines) {
        await tx.invoiceLine.deleteMany({ where: { invoiceId: id } });
        await tx.invoiceLine.createMany({
          data: lines.map((l, i) => ({ invoiceId: id, position: i + 1, ...l, amountSen: l.quantity * l.unitPriceSen })),
        });
      }
      const after = await tx.invoice.update({
        where: { id },
        data: { taxRateBp, ...totals, ...(dto.dueDate ? { dueDate: dto.dueDate } : {}), ...(dto.notes !== undefined ? { notes: dto.notes } : {}) },
      });
      await this.audit.record(tx, {
        userId: user.id, action: 'UPDATE', entity: 'Invoice', entityId: id, before: snapshot(before), after: snapshot(after),
      });
    });
    return this.get(id);
  }

  async issue(id: string, user: AuthUser) {
    await this.prisma.$transaction(async (tx) => {
      await this.lock(tx, id);
      const before = await tx.invoice.findUnique({ where: { id } });
      if (!before) throw invoiceNotFound();
      if (before.status !== 'DRAFT') {
        throw new ConflictException({ code: 'INVOICE_NOT_DRAFT', message: 'Only draft invoices can be issued' });
      }
      if (before.totalSen <= 0) {
        throw new ConflictException({ code: 'INVOICE_ZERO_TOTAL', message: 'An invoice with no amount due cannot be issued' });
      }
      const after = await tx.invoice.update({ where: { id }, data: { status: 'ISSUED', issuedAt: new Date() } });
      await this.audit.record(tx, {
        userId: user.id, action: 'ISSUE', entity: 'Invoice', entityId: id, before: snapshot(before), after: snapshot(after),
      });
    });
    return this.get(id);
  }

  async voidInvoice(id: string, dto: ReasonDto, user: AuthUser) {
    await this.prisma.$transaction(async (tx) => {
      await this.lock(tx, id);
      const before = await tx.invoice.findUnique({ where: { id } });
      if (!before) throw invoiceNotFound();
      if (before.status === 'VOID') throw new ConflictException({ code: 'ALREADY_VOID', message: 'This invoice is already void' });
      if (before.paidSen > 0) {
        throw new ConflictException({
          code: 'INVOICE_HAS_PAYMENTS',
          message: 'Reverse the recorded payments before voiding this invoice',
        });
      }
      const after = await tx.invoice.update({ where: { id }, data: { status: 'VOID', voidedAt: new Date(), voidReason: dto.reason } });
      await this.audit.record(tx, {
        userId: user.id, action: 'VOID', entity: 'Invoice', entityId: id,
        before: snapshot(before), after: { ...snapshot(after), reason: dto.reason },
      });
    });
    return this.get(id);
  }

  async recordPayment(id: string, dto: RecordPaymentDto, user: AuthUser) {
    return this.prisma.$transaction(async (tx) => {
      await this.lock(tx, id);
      const inv = await tx.invoice.findUnique({ where: { id } });
      if (!inv) throw invoiceNotFound();
      if (inv.status !== 'ISSUED' && inv.status !== 'PARTIALLY_PAID') {
        throw new ConflictException({
          code: 'INVOICE_NOT_PAYABLE',
          message: inv.status === 'PAID' ? 'This invoice is already fully paid' : 'Payments can only be recorded on issued invoices',
        });
      }
      if (dto.paidOn.toISOString().slice(0, 10) > todayMy()) {
        throw invalid('Payment date cannot be in the future', 'paidOn');
      }
      const balance = inv.totalSen - inv.paidSen;
      if (dto.amountSen > balance) {
        throw new ConflictException({
          code: 'OVERPAYMENT',
          message: `The amount is more than the balance due`,
          details: { balanceSen: balance, amountSen: dto.amountSen },
        });
      }
      const payment = await tx.payment.create({
        data: {
          reference: await nextReference(tx, 'PAY'), invoiceId: id, amountSen: dto.amountSen, method: dto.method,
          paidOn: dto.paidOn, note: dto.note ?? null, recordedById: user.id,
        },
      });
      const paidSen = inv.paidSen + dto.amountSen;
      const after = await tx.invoice.update({ where: { id }, data: { paidSen, status: statusAfterPayment(inv.totalSen, paidSen) } });
      await this.audit.record(tx, {
        userId: user.id, action: 'PAYMENT_RECORDED', entity: 'Invoice', entityId: id,
        before: snapshot(inv), after: { ...snapshot(after), payment: payment.reference, amountSen: dto.amountSen },
      });
      return { payment, invoice: view(after) };
    });
  }

  async reversePayment(paymentId: string, dto: ReasonDto, user: AuthUser) {
    return this.prisma.$transaction(async (tx) => {
      const found = await tx.payment.findUnique({ where: { id: paymentId } });
      if (!found) throw paymentNotFound();
      await this.lock(tx, found.invoiceId);
      const payment = await tx.payment.findUnique({ where: { id: paymentId } }); // re-read under the lock
      if (!payment) throw paymentNotFound();
      if (payment.status === 'REVERSED') {
        throw new ConflictException({ code: 'ALREADY_REVERSED', message: 'This payment is already reversed' });
      }
      const inv = await tx.invoice.findUniqueOrThrow({ where: { id: payment.invoiceId } });
      const reversed = await tx.payment.update({
        where: { id: paymentId },
        data: { status: 'REVERSED', reversedAt: new Date(), reversedById: user.id, reverseReason: dto.reason },
      });
      const paidSen = inv.paidSen - payment.amountSen;
      const after = await tx.invoice.update({ where: { id: inv.id }, data: { paidSen, status: statusAfterPayment(inv.totalSen, paidSen) } });
      await this.audit.record(tx, {
        userId: user.id, action: 'PAYMENT_REVERSED', entity: 'Invoice', entityId: inv.id,
        before: snapshot(inv), after: { ...snapshot(after), payment: payment.reference, reason: dto.reason },
      });
      return { payment: reversed, invoice: view(after) };
    });
  }

  async list(q: ListInvoicesQuery) {
    const open = ['ISSUED', 'PARTIALLY_PAID'] as const;
    const where: Prisma.InvoiceWhereInput = {
      ...(q.status ? { status: q.status } : {}),
      ...(q.companyId ? { companyId: q.companyId } : {}),
      ...(q.overdue ? { status: { in: [...open] }, dueDate: { lt: new Date(`${todayMy()}T00:00:00.000Z`) } } : {}),
      ...(q.search
        ? { OR: [{ reference: { contains: q.search, mode: 'insensitive' } }, { company: { name: { contains: q.search, mode: 'insensitive' } } }] }
        : {}),
    };
    const [rows, total] = await Promise.all([
      this.prisma.invoice.findMany({
        where, include: { company: { select: { id: true, name: true } } }, orderBy: { createdAt: 'desc' },
        skip: (q.page - 1) * q.pageSize, take: q.pageSize,
      }),
      this.prisma.invoice.count({ where }),
    ]);
    return { items: rows.map((r) => ({ ...view(r), company: r.company })), meta: pageMeta(q.page, q.pageSize, total) };
  }

  async pdf(id: string): Promise<{ filename: string; buffer: Buffer }> {
    const i = await this.get(id);
    if (i.status === 'DRAFT') {
      throw new ConflictException({ code: 'INVOICE_NOT_ISSUED', message: 'A draft invoice has no PDF yet. Issue it first.' });
    }
    const company = await this.prisma.company.findUniqueOrThrow({
      where: { id: i.company.id }, select: { name: true, reference: true, address: true, registrationNo: true, email: true, phone: true },
    });
    const buffer = await renderInvoicePdf({
      reference: i.reference, status: i.status, issuedAt: i.issuedAt, dueDate: i.dueDate, voidReason: i.voidReason,
      sessionReference: i.session?.reference ?? null, company, lines: i.lines, taxRateBp: i.taxRateBp,
      subtotalSen: i.subtotalSen, taxSen: i.taxSen, totalSen: i.totalSen, paidSen: i.paidSen,
      payments: i.payments.map((p) => ({ paidOn: p.paidOn, method: p.method, amountSen: p.amountSen, status: p.status, reference: p.reference })),
    });
    return { filename: `${i.reference}.pdf`, buffer };
  }

  async get(id: string) {
    const i = await this.prisma.invoice.findUnique({
      where: { id },
      include: {
        company: { select: { id: true, name: true, reference: true } },
        session: { select: { id: true, reference: true } },
        lines: { orderBy: { position: 'asc' } },
        payments: { orderBy: { createdAt: 'asc' }, include: { recordedBy: { select: { fullName: true } } } },
      },
    });
    if (!i) throw invoiceNotFound();
    return { ...view(i), company: i.company, session: i.session, lines: i.lines, payments: i.payments };
  }
}
