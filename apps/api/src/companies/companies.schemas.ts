import { z } from 'zod';
import { paginationSchema } from '../common/pagination.js';

// "" from a form means "no value": store NULL, never an empty string.
const blankToNull = (v: unknown) => (typeof v === 'string' && v.trim() === '' ? null : v);

const optionalText = (max: number) =>
  z.preprocess(blankToNull, z.string().trim().max(max).nullable().optional());

const optionalEmail = z.preprocess(blankToNull, z.email().max(254).nullable().optional());

const optionalPhone = z.preprocess(
  blankToNull,
  z
    .string()
    .trim()
    .regex(/^[0-9+\-\s()]{6,20}$/, 'Enter a valid phone number')
    .nullable()
    .optional(),
);

// Registration numbers are compared case-insensitively and without padding spaces,
// so "abc-123 " and "ABC-123" are the same company.
const registrationNo = z.preprocess(
  blankToNull,
  z
    .string()
    .trim()
    .max(50)
    .transform((v) => v.toUpperCase())
    .nullable()
    .optional(),
);

export const createCompanySchema = z.object({
  name: z.string().trim().min(2, 'Name must be at least 2 characters').max(200),
  registrationNo,
  industry: optionalText(100),
  email: optionalEmail,
  phone: optionalPhone,
  address: optionalText(500),
});
export type CreateCompanyDto = z.infer<typeof createCompanySchema>;

export const updateCompanySchema = createCompanySchema
  .partial()
  .refine((v) => Object.keys(v).length > 0, 'Provide at least one field to update');
export type UpdateCompanyDto = z.infer<typeof updateCompanySchema>;

export const listCompaniesSchema = paginationSchema.extend({
  search: z.string().trim().max(100).optional(),
  status: z.enum(['ACTIVE', 'ARCHIVED']).optional(),
  sort: z.enum(['name', 'reference', 'createdAt']).default('createdAt'),
  order: z.enum(['asc', 'desc']).default('desc'),
});
export type ListCompaniesQuery = z.infer<typeof listCompaniesSchema>;

export const contactSchema = z.object({
  name: z.string().trim().min(2).max(200),
  email: optionalEmail,
  phone: optionalPhone,
  jobTitle: optionalText(100),
  isPrimary: z.boolean().optional(),
});
export type ContactDto = z.infer<typeof contactSchema>;

export const updateContactSchema = contactSchema
  .partial()
  .refine((v) => Object.keys(v).length > 0, 'Provide at least one field to update');
export type UpdateContactDto = z.infer<typeof updateContactSchema>;

export const uuidParam = z.uuid();
