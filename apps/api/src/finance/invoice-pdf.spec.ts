import { layoutInvoice, renderInvoicePdf, rm, type InvoicePdfData } from './invoice-pdf.js';

const base: InvoicePdfData = {
  reference: 'INV-000123', status: 'PARTIALLY_PAID', issuedAt: new Date('2026-12-17T01:00:00Z'), dueDate: new Date('2027-01-16T00:00:00Z'),
  voidReason: null, sessionReference: 'SES-000010',
  company: { name: 'Aurora Logistics Sdn Bhd', reference: 'COM-000001', address: 'Level 3, KL', registrationNo: '202001012345', email: 'hr@aurora.example', phone: null },
  lines: [{ description: 'Leadership Essentials', quantity: 3, unitPriceSen: 125_050, amountSen: 375_150 }],
  taxRateBp: 800, subtotalSen: 375_150, taxSen: 30_012, totalSen: 405_162, paidSen: 100_000,
  payments: [
    { paidOn: new Date('2026-12-18T00:00:00Z'), method: 'BANK_TRANSFER', amountSen: 100_000, status: 'RECORDED', reference: 'PAY-000001' },
    { paidOn: new Date('2026-12-18T00:00:00Z'), method: 'CASH', amountSen: 5_000, status: 'REVERSED', reference: 'PAY-000002' },
  ],
};

describe('rm', () => {
  it.each([[0, 'RM 0.00'], [5, 'RM 0.05'], [125_050, 'RM 1,250.50'], [100_000_000, 'RM 1,000,000.00']])('%i sen = %s', (sen, text) => {
    expect(rm(sen)).toBe(text);
  });
});

describe('layoutInvoice', () => {
  it('shows the amounts exactly as stored, with tax and balance due', () => {
    const l = layoutInvoice(base);
    expect(l.rows).toEqual([['Leadership Essentials', '3', 'RM 1,250.50', 'RM 3,751.50']]);
    expect(l.totals).toEqual([['Subtotal', 'RM 3,751.50'], ['Tax (8%)', 'RM 300.12'], ['Total', 'RM 4,051.62'], ['Paid', 'RM 1,000.00'], ['Balance due', 'RM 3,051.62']]);
    expect(l.meta).toContainEqual(['Status', 'Part paid']);
    expect(l.meta).toContainEqual(['Session', 'SES-000010']);
  });

  it('lists only payments that still count, not reversed ones', () => {
    const l = layoutInvoice(base);
    expect(l.payments).toHaveLength(1);
    expect(l.payments[0]).toEqual([expect.any(String), 'Bank transfer', 'PAY-000001', 'RM 1,000.00']);
  });

  it('a void invoice owes nothing and says why', () => {
    const l = layoutInvoice({ ...base, status: 'VOID', voidReason: 'Raised in error', paidSen: 0, payments: [] });
    expect(l.title).toBe('INVOICE INV-000123 (VOID)');
    expect(l.totals.at(-1)).toEqual(['Balance', 'RM 0.00']);
    expect(l.voidReason).toBe('Raised in error');
  });

  it('prints fractional tax rates and leaves out missing company details', () => {
    const l = layoutInvoice({ ...base, taxRateBp: 625, company: { ...base.company, address: null, registrationNo: null, email: null } });
    expect(l.totals[1][0]).toBe('Tax (6.25%)');
    expect(l.billTo).toEqual(['Aurora Logistics Sdn Bhd']);
  });
});

describe('renderInvoicePdf', () => {
  it('produces a real PDF, including for many lines that need a second page', async () => {
    const one = await renderInvoicePdf(base);
    expect(one.subarray(0, 5).toString()).toBe('%PDF-');
    const lines = Array.from({ length: 60 }, (_, i) => ({ description: `Line item number ${i + 1} with a reasonably long description`, quantity: 1, unitPriceSen: 1000, amountSen: 1000 }));
    const many = await renderInvoicePdf({ ...base, lines });
    expect(many.subarray(0, 5).toString()).toBe('%PDF-');
    expect(many.length).toBeGreaterThan(one.length);
    expect((many.toString('latin1').match(/\/Type \/Page\b/g) ?? []).length).toBeGreaterThanOrEqual(2);
  });
});
