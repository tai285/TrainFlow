import { z } from 'zod';
import { paginationSchema } from '../common/pagination.js';

export const listCertificatesSchema = paginationSchema.extend({
  search: z.string().trim().max(100).optional(),
  status: z.enum(['ISSUED', 'REVOKED']).optional(),
  sessionId: z.uuid().optional(),
});
export type ListCertificatesQuery = z.infer<typeof listCertificatesSchema>;

export const revokeCertificateSchema = z.object({ reason: z.string().trim().min(3).max(500) });
export type RevokeCertificateDto = z.infer<typeof revokeCertificateSchema>;

// Public lookup code: 12 url-safe characters, nothing else is accepted.
export const verificationCodeSchema = z.string().regex(/^[A-Za-z0-9_-]{12}$/);
