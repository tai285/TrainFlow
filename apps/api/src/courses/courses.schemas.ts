import { z } from 'zod';
import { paginationSchema } from '../common/pagination.js';

const blankToNull = (v: unknown) => (typeof v === 'string' && v.trim() === '' ? null : v);
const optionalText = (max: number) =>
  z.preprocess(blankToNull, z.string().trim().max(max).nullable().optional());

// Money is always integer sen. The UI converts RM <-> sen; the API never sees decimals.
const sen = z.number().int().min(0).max(1_000_000_000);

const code = z
  .string()
  .trim()
  .transform((v) => v.toUpperCase())
  .pipe(z.string().regex(/^[A-Z0-9][A-Z0-9-]{1,19}$/, 'Use 2-20 letters, digits or hyphens'));

export const createCourseSchema = z.object({
  code,
  name: z.string().trim().min(2).max(200),
  categoryId: z.uuid(),
  description: optionalText(5000),
  objectives: optionalText(5000),
  durationDays: z.number().int().min(1).max(365),
  feeSen: sen,
  minParticipants: z.number().int().min(1).max(1000).default(1),
  maxParticipants: z.number().int().min(1).max(1000),
});
export type CreateCourseDto = z.infer<typeof createCourseSchema>;

export const updateCourseSchema = z
  .object({
    code,
    name: z.string().trim().min(2).max(200),
    categoryId: z.uuid(),
    description: optionalText(5000),
    objectives: optionalText(5000),
    durationDays: z.number().int().min(1).max(365),
    feeSen: sen,
    minParticipants: z.number().int().min(1).max(1000),
    maxParticipants: z.number().int().min(1).max(1000),
  })
  .partial()
  .refine((v) => Object.keys(v).length > 0, 'Provide at least one field to update');
export type UpdateCourseDto = z.infer<typeof updateCourseSchema>;

export const listCoursesSchema = paginationSchema.extend({
  search: z.string().trim().max(100).optional(),
  status: z.enum(['ACTIVE', 'ARCHIVED']).optional(),
  categoryId: z.uuid().optional(),
  sort: z.enum(['name', 'code', 'feeSen', 'createdAt']).default('name'),
  order: z.enum(['asc', 'desc']).default('asc'),
});
export type ListCoursesQuery = z.infer<typeof listCoursesSchema>;

export const categorySchema = z.object({
  name: z.string().trim().min(2).max(100),
  description: optionalText(500),
});
export type CategoryDto = z.infer<typeof categorySchema>;
