import type { Prisma } from '../generated/client.js';

// One Postgres sequence per record type (ADR-004). The map is a whitelist:
// only these constant names are ever interpolated into SQL.
const SEQUENCES = {
  COM: 'company_ref_seq',
  PAR: 'participant_ref_seq',
  CRS: 'course_ref_seq',
  TRN: 'trainer_ref_seq',
  SES: 'session_ref_seq',
  ENR: 'enrolment_ref_seq',
  REQ: 'request_ref_seq',
  CER: 'certificate_ref_seq',
  INV: 'invoice_ref_seq',
  PAY: 'payment_ref_seq',
} as const;
export type ReferencePrefix = keyof typeof SEQUENCES;

export const formatReference = (prefix: ReferencePrefix, n: bigint | number) =>
  `${prefix}-${String(n).padStart(6, '0')}`;

// nextval() is atomic, so concurrent inserts never receive the same number.
export async function nextReference(tx: Prisma.TransactionClient, prefix: ReferencePrefix) {
  const seq = SEQUENCES[prefix];
  const rows = await tx.$queryRawUnsafe<{ n: bigint }[]>(`SELECT nextval('${seq}') AS n`);
  return formatReference(prefix, rows[0].n);
}
