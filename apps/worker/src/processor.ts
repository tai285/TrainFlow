import { UnrecoverableError } from 'bullmq';
import type { Pool } from 'pg';
import type { Mail, MailTransport } from './email.js';
import { markProcessed } from './outbox.js';

export interface EmailJobData {
  eventId: string;
  payload: unknown;
}

const EMAIL = /^[^\s@<>",;]+@[^\s@<>",;]+\.[^\s@<>",;]+$/;
// Headers end at a line break. A break inside a subject would let a message smuggle in extra headers.
const LINE_BREAKS = new RegExp('[\r\n\u2028\u2029]+', 'g');
const oneLine = (s: string) => s.replace(LINE_BREAKS, ' ').trim();

/** Turns an outbox payload into a mail, refusing anything malformed. A malformed event can never succeed, so it is not retried. */
export function buildMail(payload: unknown, publicWebUrl: string): Mail {
  const p = (payload ?? {}) as Record<string, unknown>;
  const to = typeof p.to === 'string' ? p.to.trim() : '';
  const subject = typeof p.subject === 'string' ? oneLine(p.subject) : '';
  const body = typeof p.body === 'string' ? p.body : '';
  const link = p.link === null || p.link === undefined ? null : p.link;
  if (!EMAIL.test(to) || to.length > 254) throw new UnrecoverableError('Invalid recipient address');
  if (subject.length < 1 || subject.length > 300) throw new UnrecoverableError('Invalid subject');
  if (body.length > 5000) throw new UnrecoverableError('Body too long');
  if (link !== null && (typeof link !== 'string' || !link.startsWith('/') || link.startsWith('//') || /[\r\n\s]/.test(link))) {
    throw new UnrecoverableError('Invalid link'); // only in-app paths; never a link to another site
  }
  const lines = [subject, ...(body ? ['', body] : []), ...(link ? ['', `Open: ${publicWebUrl.replace(/\/+$/, '')}${link}`] : [])];
  return { to, subject, text: lines.join('\n') };
}

export async function processEmailJob(
  deps: { pool: Pool; transport: MailTransport; publicWebUrl: string },
  job: { data: EmailJobData; attemptsMade: number },
) {
  const mail = buildMail(job.data.payload, deps.publicWebUrl);
  await deps.transport.send(job.data.eventId, mail);
  await markProcessed(deps.pool, job.data.eventId, job.attemptsMade + 1);
}
