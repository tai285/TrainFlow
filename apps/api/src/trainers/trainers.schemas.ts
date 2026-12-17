import { z } from 'zod';
import { paginationSchema } from '../common/pagination.js';

const blankToNull = (v: unknown) => (typeof v === 'string' && v.trim() === '' ? null : v);
const optionalPhone = z.preprocess(
  blankToNull,
  z.string().trim().regex(/^[0-9+\-\s()]{6,20}$/, 'Enter a valid phone number').nullable().optional(),
);
const expertise = z.array(z.string().trim().min(1).max(60)).max(20);

export const createTrainerSchema = z.object({
  fullName: z.string().trim().min(2).max(200),
  email: z.email().max(254).transform((v) => v.toLowerCase()),
  phone: optionalPhone,
  expertise: expertise.default([]),
  qualifications: z.preprocess(blankToNull, z.string().trim().max(2000).nullable().optional()),
  dailyRateSen: z.number().int().min(0).max(100_000_000).default(0),
});
export type CreateTrainerDto = z.infer<typeof createTrainerSchema>;

export const updateTrainerSchema = createTrainerSchema
  .partial()
  .extend({ status: z.enum(['ACTIVE', 'INACTIVE']).optional() })
  .refine((v) => Object.keys(v).length > 0, 'Provide at least one field to update');
export type UpdateTrainerDto = z.infer<typeof updateTrainerSchema>;

export const listTrainersSchema = paginationSchema.extend({
  search: z.string().trim().max(100).optional(),
  status: z.enum(['ACTIVE', 'INACTIVE']).optional(),
});
export type ListTrainersQuery = z.infer<typeof listTrainersSchema>;

const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD');
export const unavailabilitySchema = z
  .object({ startsOn: day, endsOn: day, reason: z.preprocess(blankToNull, z.string().trim().max(200).nullable().optional()) })
  .refine((v) => v.endsOn >= v.startsOn, { message: 'End date must not be before start date', path: ['endsOn'] });
export type UnavailabilityDto = z.infer<typeof unavailabilitySchema>;

export const availabilityQuerySchema = z
  .object({ startsAt: z.coerce.date(), endsAt: z.coerce.date() })
  .refine((v) => v.endsAt > v.startsAt, { message: 'endsAt must be after startsAt', path: ['endsAt'] });
export type AvailabilityQuery = z.infer<typeof availabilityQuerySchema>;

export const scheduleQuerySchema = z.object({
  from: z.coerce.date().optional(),
  to: z.coerce.date().optional(),
});
export type ScheduleQuery = z.infer<typeof scheduleQuerySchema>;
