import { z } from 'zod';
import { paginationSchema } from '../common/pagination.js';

const blankToNull = (v: unknown) => (typeof v === 'string' && v.trim() === '' ? null : v);
const dateOnly = z.iso.date().transform((s) => new Date(`${s}T00:00:00.000Z`));

export const MAX_TOTAL_SEN = 2_000_000_000; // stays inside a 32-bit column, about RM 20 million

const lineSchema = z.object({
  description: z.string().trim().min(2).max(300),
  quantity: z.number().int().min(1).max(100_000),
  unitPriceSen: z.number().int().min(0).max(1_000_000_00),
});
export type LineDto = z.infer<typeof lineSchema>;

const taxRate = z.number().int().min(0).max(10_000);
const notes = z.preprocess(blankToNull, z.string().trim().max(1000).nullable().optional());

export const createInvoiceSchema = z.object({
  companyId: z.uuid(),
  sessionId: z.uuid().nullable().optional(), // with no lines given, lines are built from this session
  lines: z.array(lineSchema).max(50).optional(),
  taxRateBp: taxRate.default(0),
  dueInDays: z.number().int().min(0).max(365).default(30),
  notes,
});
export type CreateInvoiceDto = z.infer<typeof createInvoiceSchema>;

export const updateInvoiceSchema = z
  .object({
    lines: z.array(lineSchema).min(1).max(50),
    taxRateBp: taxRate,
    dueDate: dateOnly,
    notes,
  })
  .partial()
  .refine((v) => Object.keys(v).length > 0, 'Nothing to update');
export type UpdateInvoiceDto = z.infer<typeof updateInvoiceSchema>;

export const reasonSchema = z.object({ reason: z.string().trim().min(3).max(500) });
export type ReasonDto = z.infer<typeof reasonSchema>;

export const recordPaymentSchema = z.object({
  amountSen: z.number().int().min(1).max(MAX_TOTAL_SEN),
  method: z.enum(['BANK_TRANSFER', 'CHEQUE', 'CASH', 'CARD', 'OTHER']),
  paidOn: dateOnly,
  note: notes,
});
export type RecordPaymentDto = z.infer<typeof recordPaymentSchema>;

export const listInvoicesSchema = paginationSchema.extend({
  search: z.string().trim().max(100).optional(),
  status: z.enum(['DRAFT', 'ISSUED', 'PARTIALLY_PAID', 'PAID', 'VOID']).optional(),
  companyId: z.uuid().optional(),
  overdue: z.enum(['true']).optional(),
});
export type ListInvoicesQuery = z.infer<typeof listInvoicesSchema>;
