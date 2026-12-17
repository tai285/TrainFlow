import { z } from 'zod';
import { paginationSchema } from '../common/pagination.js';

export const createEnrolmentsSchema = z.object({
  sessionId: z.uuid(),
  participantIds: z.array(z.uuid()).min(1).max(100),
  // If the session cannot seat everyone: true = waitlist the rest, false = reject the whole request.
  waitlistIfFull: z.boolean().default(false),
});
export type CreateEnrolmentsDto = z.infer<typeof createEnrolmentsSchema>;

export const cancelEnrolmentSchema = z.object({
  reason: z.string().trim().min(3, 'Give a reason (at least 3 characters)').max(500),
});
export type CancelEnrolmentDto = z.infer<typeof cancelEnrolmentSchema>;

export const listEnrolmentsSchema = paginationSchema.extend({
  sessionId: z.uuid().optional(),
  participantId: z.uuid().optional(),
  companyId: z.uuid().optional(),
  status: z.enum(['CONFIRMED', 'WAITLISTED', 'CANCELLED', 'COMPLETED']).optional(),
  search: z.string().trim().max(100).optional(),
});
export type ListEnrolmentsQuery = z.infer<typeof listEnrolmentsSchema>;
