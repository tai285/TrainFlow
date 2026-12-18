import { z } from 'zod';
import { paginationSchema } from '../common/pagination.js';

const blankToNull = (v: unknown) => (typeof v === 'string' && v.trim() === '' ? null : v);
const dateTime = z.iso.datetime({ offset: true }).transform((s) => new Date(s));
const optionalText = (max: number) =>
  z.preprocess(blankToNull, z.string().trim().max(max).nullable().optional());
const optionalUrl = z.preprocess(blankToNull, z.url().max(500).nullable().optional());

const base = {
  courseId: z.uuid(),
  companyId: z.uuid().nullable().optional(), // set for in-house sessions
  startsAt: dateTime,
  endsAt: dateTime,
  deliveryMode: z.enum(['IN_PERSON', 'ONLINE']).default('IN_PERSON'),
  venue: optionalText(300),
  onlineUrl: optionalUrl,
  capacity: z.number().int().min(1).max(1000).optional(), // defaults to the course maximum
};

export const createSessionSchema = z.object({
  ...base,
  trainerIds: z.array(z.uuid()).max(10).default([]),
});
export type CreateSessionDto = z.infer<typeof createSessionSchema>;

export const updateSessionSchema = z
  .object({
    companyId: base.companyId,
    startsAt: dateTime,
    endsAt: dateTime,
    deliveryMode: z.enum(['IN_PERSON', 'ONLINE']),
    venue: base.venue,
    onlineUrl: base.onlineUrl,
    capacity: z.number().int().min(1).max(1000),
  })
  .partial()
  .refine((v) => Object.keys(v).length > 0, 'Provide at least one field to update');
export type UpdateSessionDto = z.infer<typeof updateSessionSchema>;

export const SESSION_STATUSES = ['DRAFT', 'OPEN', 'IN_PROGRESS', 'COMPLETED', 'CANCELLED'] as const;
export const changeStatusSchema = z.object({ status: z.enum(SESSION_STATUSES) });
export type ChangeStatusDto = z.infer<typeof changeStatusSchema>;

export const assignTrainerSchema = z.object({
  trainerId: z.uuid(),
  feeSen: z.number().int().min(0).max(100_000_000).optional(),
});
export type AssignTrainerDto = z.infer<typeof assignTrainerSchema>;

export const listSessionsSchema = paginationSchema.extend({
  search: z.string().trim().max(100).optional(),
  status: z.enum(SESSION_STATUSES).optional(),
  courseId: z.uuid().optional(),
  companyId: z.uuid().optional(),
  trainerId: z.uuid().optional(),
  from: z.coerce.date().optional(),
  to: z.coerce.date().optional(),
  order: z.enum(['asc', 'desc']).default('asc'),
});
export type ListSessionsQuery = z.infer<typeof listSessionsSchema>;

// Allowed status moves. COMPLETED and CANCELLED are final.
export const STATUS_TRANSITIONS: Record<(typeof SESSION_STATUSES)[number], readonly (typeof SESSION_STATUSES)[number][]> = {
  DRAFT: ['OPEN', 'CANCELLED'],
  OPEN: ['IN_PROGRESS', 'COMPLETED', 'CANCELLED'],
  IN_PROGRESS: ['COMPLETED', 'CANCELLED'],
  COMPLETED: [],
  CANCELLED: [],
};
