import { z } from 'zod';

// `before` is an opaque cursor: the time (ms) and id of the last item the client already has.
export const CURSOR = /^\d{10,15}\.[0-9a-f-]{36}$/;

export const activityQuerySchema = z
  .object({
    entity: z.string().regex(/^[A-Za-z][A-Za-z0-9]{0,59}$/, 'entity must be a name such as Company').optional(),
    entityId: z.string().min(1).max(100).optional(),
    limit: z.coerce.number().int().min(1).max(100).default(20),
    before: z.string().regex(CURSOR, 'before must be a cursor from a previous response').optional(),
  })
  .strict();
export type ActivityQuery = z.infer<typeof activityQuerySchema>;
