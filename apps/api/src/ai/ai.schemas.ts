import { z } from 'zod';
import { paginationSchema } from '../common/pagination.js';
import { createRequestSchema } from '../requests/requests.schemas.js';

export const createExtractionSchema = z.object({ emailText: z.string().trim().min(20, 'Paste the whole email').max(20_000) });
export type CreateExtractionDto = z.infer<typeof createExtractionSchema>;

// The reviewer's final, human-checked values. They are validated exactly like a manually typed request;
// the source is forced to AI_EMAIL by the server, never taken from the client.
export const acceptExtractionSchema = createRequestSchema;
export type AcceptExtractionDto = z.infer<typeof acceptExtractionSchema>;

export const rejectExtractionSchema = z.object({ reason: z.string().trim().min(3).max(500) });
export type RejectExtractionDto = z.infer<typeof rejectExtractionSchema>;

export const listExtractionsSchema = paginationSchema.extend({
  status: z.enum(['PENDING_REVIEW', 'ACCEPTED', 'REJECTED', 'FAILED']).optional(),
});
export type ListExtractionsQuery = z.infer<typeof listExtractionsSchema>;
