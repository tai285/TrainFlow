import { z } from 'zod';
import { paginationSchema } from '../common/pagination.js';

const blankToNull = (v: unknown) => (typeof v === 'string' && v.trim() === '' ? null : v);
const optionalText = (max: number) =>
  z.preprocess(blankToNull, z.string().trim().max(max).nullable().optional());

// Emails are stored lowercase so "Ali@X.com" and "ali@x.com" are one person.
const optionalEmail = z.preprocess(
  blankToNull,
  z.email().max(254).transform((v) => v.toLowerCase()).nullable().optional(),
);
const optionalPhone = z.preprocess(
  blankToNull,
  z.string().trim().regex(/^[0-9+\-\s()]{6,20}$/, 'Enter a valid phone number').nullable().optional(),
);

export const createParticipantSchema = z.object({
  companyId: z.uuid(),
  fullName: z.string().trim().min(2).max(200),
  email: optionalEmail,
  phone: optionalPhone,
  jobTitle: optionalText(100),
  department: optionalText(100),
});
export type CreateParticipantDto = z.infer<typeof createParticipantSchema>;

export const updateParticipantSchema = createParticipantSchema
  .extend({ status: z.enum(['ACTIVE', 'INACTIVE']) })
  .partial()
  .refine((v) => Object.keys(v).length > 0, 'Provide at least one field to update');
export type UpdateParticipantDto = z.infer<typeof updateParticipantSchema>;

export const listParticipantsSchema = paginationSchema.extend({
  search: z.string().trim().max(100).optional(),
  companyId: z.uuid().optional(),
  status: z.enum(['ACTIVE', 'INACTIVE']).optional(),
  sort: z.enum(['fullName', 'reference', 'createdAt']).default('fullName'),
  order: z.enum(['asc', 'desc']).default('asc'),
});
export type ListParticipantsQuery = z.infer<typeof listParticipantsSchema>;

export const duplicateCheckSchema = z.object({
  companyId: z.uuid(),
  fullName: z.string().trim().min(2).max(200),
  email: optionalEmail,
});
export type DuplicateCheckDto = z.infer<typeof duplicateCheckSchema>;

// "  Ahmad   bin  ALI " and "ahmad bin ali" are the same name for matching purposes.
export const normaliseName = (s: string) => s.trim().replace(/\s+/g, ' ').toLowerCase();
