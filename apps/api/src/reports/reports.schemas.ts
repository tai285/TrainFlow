import { z } from 'zod';

export const rangeSchema = z
  .object({ from: z.iso.date().optional(), to: z.iso.date().optional() })
  .refine((v) => !v.from || !v.to || v.from <= v.to, { message: 'from must not be after to', path: ['from'] });
export type RangeQuery = z.infer<typeof rangeSchema>;
