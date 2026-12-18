import { Queue, UnrecoverableError, Worker } from 'bullmq';
import type { Redis } from 'ioredis';
import type { Pool } from 'pg';
import type { MailTransport } from './email.js';
import { markFailed, type OutboxRow } from './outbox.js';
import { processEmailJob, type EmailJobData } from './processor.js';

export interface RetryPolicy {
  attempts: number;
  backoffMs: number;
}
export const DEFAULT_RETRY: RetryPolicy = { attempts: 5, backoffMs: 2000 };

export function createQueue(name: string, connection: Redis) {
  return new Queue<EmailJobData>(name, { connection });
}

export function enqueuer(queue: Queue<EmailJobData>, retry: RetryPolicy = DEFAULT_RETRY) {
  return async (rows: OutboxRow[]) => {
    await queue.addBulk(
      rows.map((r) => ({
        name: r.type,
        data: { eventId: r.id, payload: r.payload },
        // The row id as job id: adding the same event twice is a no-op.
        opts: { jobId: r.id, attempts: retry.attempts, backoff: { type: 'exponential', delay: retry.backoffMs }, removeOnComplete: { age: 3600 }, removeOnFail: { age: 7 * 86_400 } },
      })),
    );
  };
}

export function createWorker(
  name: string,
  connection: Redis,
  deps: { pool: Pool; transport: MailTransport; publicWebUrl: string },
  concurrency = 5,
) {
  const worker = new Worker<EmailJobData>(name, (job) => processEmailJob(deps, job), { connection, concurrency });
  // After the last allowed attempt (or an error that can never succeed) the event is parked as FAILED for a person to look at.
  worker.on('failed', (job, err) => {
    if (!job) return;
    const last = err instanceof UnrecoverableError || job.attemptsMade >= (job.opts.attempts ?? 1);
    if (last) void markFailed(deps.pool, job.data.eventId, job.attemptsMade, err.message).catch(() => undefined);
  });
  return worker;
}
