import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { PrismaService } from '../src/database/prisma.service.js';
import { createTestApp, loginAs } from './helpers.js';

type Agent = Awaited<ReturnType<typeof loginAs>>;

const RUN = (Date.now().toString(36) + Math.random().toString(36).slice(2, 6)).toUpperCase();
const TAG = `E2E ${RUN}`;
const SLOT_BASE = Date.UTC(2049, 0, 1) + (Date.now() % 300) * 3 * 86_400_000 * 3;
let counter = 0;
const today = () => new Date(Date.now() + 8 * 3_600_000).toISOString().slice(0, 10);

describe('Finance: invoices and payments (e2e, real database)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  let ops: Agent;
  let admin: Agent;
  let finance: Agent;
  let manager: Agent;
  let companyId: string;
  let courseId: string;

  const mkInvoice = async (over: Record<string, unknown> = {}) => {
    const res = await finance.post('/api/v1/invoices').send({
      companyId, lines: [{ description: 'Training', quantity: 10, unitPriceSen: 100_000 }], ...over,
    });
    expect(res.status).toBe(201);
    return res.body.data as { id: string; reference: string; totalSen: number };
  };
  const mkIssued = async (over: Record<string, unknown> = {}) => {
    const inv = await mkInvoice(over);
    expect((await finance.post(`/api/v1/invoices/${inv.id}/issue`)).status).toBe(200);
    return inv;
  };
  const pay = (id: string, amountSen: number, over: Record<string, unknown> = {}) =>
    finance.post(`/api/v1/invoices/${id}/payments`).send({ amountSen, method: 'BANK_TRANSFER', paidOn: today(), ...over });
  const getInv = async (id: string) => (await finance.get(`/api/v1/invoices/${id}`)).body.data;

  beforeAll(async () => {
    app = await createTestApp();
    prisma = app.get(PrismaService);
    [ops, admin, finance, manager] = await Promise.all([loginAs(app, 'ops'), loginAs(app, 'admin'), loginAs(app, 'finance'), loginAs(app, 'manager')]);
    const cat = await ops.post('/api/v1/course-categories').send({ name: `${TAG} category` });
    const course = await ops.post('/api/v1/courses').send({
      code: `E2${RUN}F`, name: `${TAG} course`, categoryId: cat.body.data.id, durationDays: 1, feeSen: 125_050, maxParticipants: 30,
    });
    courseId = course.body.data.id;
    companyId = (await ops.post('/api/v1/companies').send({ name: `${TAG} Client Sdn Bhd` })).body.data.id;
  });

  afterAll(async () => {
    // Payments are append-only (trigger), so test clean-up switches the guard off for this one transaction.
    await prisma.$transaction(async (tx) => {
      await tx.$executeRawUnsafe('ALTER TABLE payments DISABLE TRIGGER payments_guard_trg');
      await tx.payment.deleteMany({ where: { invoice: { company: { name: { startsWith: TAG } } } } });
      await tx.$executeRawUnsafe('ALTER TABLE payments ENABLE TRIGGER payments_guard_trg');
    });
    await prisma.invoice.deleteMany({ where: { company: { name: { startsWith: TAG } } } });
    const sessionIds = (await prisma.trainingSession.findMany({ where: { courseId }, select: { id: true } })).map((s) => s.id);
    await prisma.enrolment.deleteMany({ where: { sessionId: { in: sessionIds } } });
    await prisma.trainingSession.deleteMany({ where: { id: { in: sessionIds } } });
    await prisma.course.deleteMany({ where: { code: { startsWith: `E2${RUN}` } } });
    await prisma.courseCategory.deleteMany({ where: { name: { startsWith: TAG } } });
    await prisma.participant.deleteMany({ where: { fullName: { startsWith: TAG } } });
    await prisma.company.deleteMany({ where: { name: { startsWith: TAG } } });
    await app.close();
  });

  describe('permissions', () => {
    it('only finance and admin can use invoices; ops and manager get 403; anonymous 401', async () => {
      expect((await ops.get('/api/v1/invoices')).status).toBe(403);
      expect((await manager.get('/api/v1/invoices')).status).toBe(403);
      expect((await ops.post('/api/v1/invoices').send({ companyId, lines: [{ description: 'x1', quantity: 1, unitPriceSen: 1 }] })).status).toBe(403);
      expect((await request(app.getHttpServer()).get('/api/v1/invoices')).status).toBe(401);
      expect((await finance.get('/api/v1/invoices')).status).toBe(200);
      expect((await admin.get('/api/v1/invoices')).status).toBe(200);
    });
  });

  describe('creating', () => {
    it('stores money as integer sen with tax, and a reference', async () => {
      const inv = await mkInvoice({ taxRateBp: 800 });
      const row = await getInv(inv.id);
      expect(row.reference).toMatch(/^INV-\d{6,}$/);
      expect(row).toMatchObject({ status: 'DRAFT', subtotalSen: 1_000_000, taxSen: 80_000, totalSen: 1_080_000, paidSen: 0 });
      expect(row.lines[0].amountSen).toBe(1_000_000);
    });

    it('builds lines from a session: confirmed people of that company x course fee', async () => {
      const start = new Date(SLOT_BASE + ++counter * 3 * 86_400_000 + 8 * 3_600_000);
      const s = await ops.post('/api/v1/sessions').send({
        courseId, startsAt: start.toISOString(), endsAt: new Date(+start + 8 * 3_600_000).toISOString(), venue: 'Room', capacity: 10,
      });
      const sessionId = s.body.data.id;
      await ops.post(`/api/v1/sessions/${sessionId}/status`).send({ status: 'OPEN' });
      const ids: string[] = [];
      for (let i = 0; i < 3; i++) ids.push((await ops.post('/api/v1/participants').send({ companyId, fullName: `${TAG} p${++counter}` })).body.data.id);
      await ops.post('/api/v1/enrolments').send({ sessionId, participantIds: ids });

      const res = await finance.post('/api/v1/invoices').send({ companyId, sessionId });
      expect(res.status).toBe(201);
      expect(res.body.data.lines[0]).toMatchObject({ quantity: 3, unitPriceSen: 125_050, amountSen: 375_150 });
      expect(res.body.data.totalSen).toBe(375_150);

      const other = (await ops.post('/api/v1/companies').send({ name: `${TAG} Other Sdn Bhd` })).body.data.id;
      const none = await finance.post('/api/v1/invoices').send({ companyId: other, sessionId });
      expect(none.status).toBe(409);
      expect(none.body.error.code).toBe('NO_BILLABLE_ENROLMENTS');
    });

    it.each([
      ['no lines and no session', { lines: undefined }],
      ['a zero quantity', { lines: [{ description: 'x1', quantity: 0, unitPriceSen: 100 }] }],
      ['a fractional price', { lines: [{ description: 'x1', quantity: 1, unitPriceSen: 10.5 }] }],
      ['a negative price', { lines: [{ description: 'x1', quantity: 1, unitPriceSen: -1 }] }],
      ['tax over 100%', { taxRateBp: 10_001 }],
      ['a total beyond the limit', { lines: [{ description: 'x1', quantity: 100_000, unitPriceSen: 100_000_000 }] }],
    ])('rejects %s (400)', async (_l, over) => {
      const res = await finance.post('/api/v1/invoices').send({ companyId, lines: [{ description: 'ok', quantity: 1, unitPriceSen: 100 }], ...over });
      expect(res.status).toBe(400);
    });

    it('refuses an archived company (409)', async () => {
      const c = (await ops.post('/api/v1/companies').send({ name: `${TAG} Archived Sdn Bhd` })).body.data.id;
      await ops.post(`/api/v1/companies/${c}/archive`);
      const res = await finance.post('/api/v1/invoices').send({ companyId: c, lines: [{ description: 'ok', quantity: 1, unitPriceSen: 100 }] });
      expect(res.status).toBe(409);
      expect(res.body.error.code).toBe('COMPANY_ARCHIVED');
    });
  });

  describe('lifecycle', () => {
    it('drafts are editable; issued invoices are frozen', async () => {
      const inv = await mkInvoice();
      const edit = await finance.patch(`/api/v1/invoices/${inv.id}`).send({ lines: [{ description: 'Revised', quantity: 2, unitPriceSen: 50_000 }], taxRateBp: 600 });
      expect(edit.status).toBe(200);
      expect(edit.body.data).toMatchObject({ subtotalSen: 100_000, taxSen: 6_000, totalSen: 106_000 });
      expect((await finance.post(`/api/v1/invoices/${inv.id}/issue`)).status).toBe(200);
      const again = await finance.patch(`/api/v1/invoices/${inv.id}`).send({ taxRateBp: 0 });
      expect(again.status).toBe(409);
      expect(again.body.error.code).toBe('INVOICE_NOT_DRAFT');
      expect((await finance.post(`/api/v1/invoices/${inv.id}/issue`)).status).toBe(409);
    });

    it('cannot pay a draft; cannot void without a reason; voiding is final', async () => {
      const inv = await mkInvoice();
      expect((await pay(inv.id, 100)).status).toBe(409);
      expect((await finance.post(`/api/v1/invoices/${inv.id}/void`).send({ reason: '' })).status).toBe(400);
      expect((await finance.post(`/api/v1/invoices/${inv.id}/void`).send({ reason: 'Wrong client' })).status).toBe(200);
      expect((await getInv(inv.id)).status).toBe('VOID');
      expect((await finance.post(`/api/v1/invoices/${inv.id}/void`).send({ reason: 'Again' })).status).toBe(409);
      expect((await finance.post(`/api/v1/invoices/${inv.id}/issue`)).status).toBe(409);
    });
  });

  describe('payments', () => {
    it('partial then full payment moves the status and balance', async () => {
      const inv = await mkIssued(); // total 1,000,000
      const a = await pay(inv.id, 400_000);
      expect(a.status).toBe(201);
      expect(a.body.data.invoice).toMatchObject({ status: 'PARTIALLY_PAID', paidSen: 400_000, balanceSen: 600_000 });
      expect(a.body.data.payment.reference).toMatch(/^PAY-\d{6,}$/);
      const b = await pay(inv.id, 600_000);
      expect(b.body.data.invoice).toMatchObject({ status: 'PAID', balanceSen: 0 });
      const full = await pay(inv.id, 1);
      expect(full.status).toBe(409);
      expect(full.body.error.code).toBe('INVOICE_NOT_PAYABLE');
    });

    it('refuses overpayment, zero, fractions, future dates and unknown methods', async () => {
      const inv = await mkIssued();
      const over = await pay(inv.id, 1_000_001);
      expect(over.status).toBe(409);
      expect(over.body.error.code).toBe('OVERPAYMENT');
      expect((await pay(inv.id, 0)).status).toBe(400);
      expect((await pay(inv.id, 10.5)).status).toBe(400);
      expect((await pay(inv.id, 100, { method: 'BARTER' })).status).toBe(400);
      const future = new Date(Date.now() + 5 * 86_400_000).toISOString().slice(0, 10);
      expect((await pay(inv.id, 100, { paidOn: future })).status).toBe(400);
      expect((await getInv(inv.id)).paidSen).toBe(0);
    });

    it('only roles with payment:write can record; admin can too', async () => {
      const inv = await mkIssued();
      expect((await ops.post(`/api/v1/invoices/${inv.id}/payments`).send({ amountSen: 100, method: 'CASH', paidOn: today() })).status).toBe(403);
      expect((await admin.post(`/api/v1/invoices/${inv.id}/payments`).send({ amountSen: 100, method: 'CASH', paidOn: today() })).status).toBe(201);
    });

    it('reversing a payment restores the balance, keeps the record, and can only happen once', async () => {
      const inv = await mkIssued();
      const p = (await pay(inv.id, 1_000_000)).body.data.payment as { id: string };
      expect((await getInv(inv.id)).status).toBe('PAID');
      expect((await finance.post(`/api/v1/payments/${p.id}/reverse`).send({ reason: '' })).status).toBe(400);
      const rev = await finance.post(`/api/v1/payments/${p.id}/reverse`).send({ reason: 'Bounced cheque' });
      expect(rev.status).toBe(200);
      expect(rev.body.data.invoice).toMatchObject({ status: 'ISSUED', paidSen: 0 });
      const row = await getInv(inv.id);
      expect(row.payments).toHaveLength(1);
      expect(row.payments[0]).toMatchObject({ status: 'REVERSED', reverseReason: 'Bounced cheque' });
      expect((await finance.post(`/api/v1/payments/${p.id}/reverse`).send({ reason: 'Twice' })).status).toBe(409);
    });

    it('an invoice with payments cannot be voided until they are reversed', async () => {
      const inv = await mkIssued();
      const p = (await pay(inv.id, 100)).body.data.payment as { id: string };
      const v = await finance.post(`/api/v1/invoices/${inv.id}/void`).send({ reason: 'Cancelled order' });
      expect(v.status).toBe(409);
      expect(v.body.error.code).toBe('INVOICE_HAS_PAYMENTS');
      await finance.post(`/api/v1/payments/${p.id}/reverse`).send({ reason: 'Refunded' });
      expect((await finance.post(`/api/v1/invoices/${inv.id}/void`).send({ reason: 'Cancelled order' })).status).toBe(200);
    });

    it('writes an audit entry for every money movement', async () => {
      const inv = await mkIssued();
      const p = (await pay(inv.id, 500)).body.data.payment as { id: string };
      await finance.post(`/api/v1/payments/${p.id}/reverse`).send({ reason: 'Typo' });
      const actions = (await prisma.auditLog.findMany({ where: { entityId: inv.id }, orderBy: { createdAt: 'asc' } })).map((a) => a.action);
      expect(actions).toEqual(['CREATE', 'ISSUE', 'PAYMENT_RECORDED', 'PAYMENT_REVERSED']);
    });
  });

  describe('concurrency and database guards', () => {
    it('8 simultaneous payments of RM 1,500 against a RM 10,000 balance: exactly 6 succeed, never overpaid', async () => {
      const inv = await mkIssued(); // total 1,000,000 sen
      const results = await Promise.all(Array.from({ length: 8 }, () => pay(inv.id, 150_000)));
      expect(results.filter((r) => r.status === 201)).toHaveLength(6);
      expect(results.filter((r) => r.status === 409).every((r) => ['OVERPAYMENT', 'INVOICE_NOT_PAYABLE'].includes(r.body.error.code))).toBe(true);
      const row = await getInv(inv.id);
      expect(row.paidSen).toBe(900_000);
      expect(row.payments).toHaveLength(6);
    }, 20_000);

    it('two simultaneous reversals of one payment: exactly one wins', async () => {
      const inv = await mkIssued();
      const p = (await pay(inv.id, 1_000)).body.data.payment as { id: string };
      const results = await Promise.all([1, 2, 3].map(() => finance.post(`/api/v1/payments/${p.id}/reverse`).send({ reason: 'Race' })));
      expect(results.filter((r) => r.status === 200)).toHaveLength(1);
      expect((await getInv(inv.id)).paidSen).toBe(0);
    });

    it('the database refuses edits and deletes of payments, and impossible invoice totals', async () => {
      const inv = await mkIssued();
      const p = (await pay(inv.id, 700)).body.data.payment as { id: string };
      await expect(prisma.payment.update({ where: { id: p.id }, data: { amountSen: 1 } })).rejects.toThrow();
      await expect(prisma.payment.delete({ where: { id: p.id } })).rejects.toThrow();
      await expect(prisma.invoice.update({ where: { id: inv.id }, data: { paidSen: 2_000_000 } })).rejects.toThrow();
      await expect(prisma.invoice.update({ where: { id: inv.id }, data: { totalSen: 5 } })).rejects.toThrow();
    });

    it('overdue invoices are flagged and filterable', async () => {
      const inv = await mkIssued({ dueInDays: 0 });
      await prisma.invoice.update({ where: { id: inv.id }, data: { dueDate: new Date(Date.now() - 5 * 86_400_000) } });
      expect((await getInv(inv.id)).isOverdue).toBe(true);
      const list = await finance.get('/api/v1/invoices').query({ overdue: 'true', companyId, pageSize: 100 });
      expect(list.body.data.items.map((i: { id: string }) => i.id)).toContain(inv.id);
      await pay(inv.id, 1_000_000);
      expect((await getInv(inv.id)).isOverdue).toBe(false);
    });
  });

  describe('invoice PDF', () => {
    const pdfOf = (who: Agent, id: string) =>
      who.get(`/api/v1/invoices/${id}/pdf`).buffer(true).parse((res, cb) => {
        const parts: Buffer[] = [];
        res.on('data', (d: Buffer) => parts.push(d));
        res.on('end', () => cb(null, Buffer.concat(parts)));
      });

    it('an issued invoice downloads as a PDF named after its reference', async () => {
      const inv = await mkIssued();
      const r = await pdfOf(finance, inv.id);
      expect(r.status).toBe(200);
      expect(r.headers['content-type']).toContain('application/pdf');
      expect(r.headers['content-disposition']).toContain(`${inv.reference}.pdf`);
      expect((r.body as Buffer).subarray(0, 5).toString()).toBe('%PDF-');
      expect((await pdfOf(admin, inv.id)).status).toBe(200);
    });

    it('part-paid, paid and void invoices all render', async () => {
      const part = await mkIssued();
      await pay(part.id, 100_000);
      expect((await pdfOf(finance, part.id)).status).toBe(200);
      const paid = await mkIssued();
      await pay(paid.id, paid.totalSen);
      expect((await pdfOf(finance, paid.id)).status).toBe(200);
      const voided = await mkIssued();
      expect((await finance.post(`/api/v1/invoices/${voided.id}/void`).send({ reason: 'Raised in error' })).status).toBe(200);
      expect((await pdfOf(finance, voided.id)).status).toBe(200);
    });

    it('a draft has no PDF yet (409), an unknown id is 404', async () => {
      const draft = await mkInvoice();
      const r = await finance.get(`/api/v1/invoices/${draft.id}/pdf`);
      expect(r.status).toBe(409);
      expect(r.body.error.code).toBe('INVOICE_NOT_ISSUED');
      expect((await finance.get('/api/v1/invoices/00000000-0000-4000-8000-000000000000/pdf')).status).toBe(404);
      expect((await finance.get('/api/v1/invoices/not-a-uuid/pdf')).status).toBe(400);
    });

    it('only people who can read invoices may download one (403 / 401)', async () => {
      const inv = await mkIssued();
      expect((await ops.get(`/api/v1/invoices/${inv.id}/pdf`)).status).toBe(403);
      expect((await manager.get(`/api/v1/invoices/${inv.id}/pdf`)).status).toBe(403);
      expect((await request(app.getHttpServer()).get(`/api/v1/invoices/${inv.id}/pdf`)).status).toBe(401);
    });
  });
});
