import type { Pool } from 'pg';

export interface OutboxRow {
  id: string;
  type: string;
  payload: unknown;
}

/**
 * Hands PENDING events to the queue. `FOR UPDATE SKIP LOCKED` lets several relays run side by side without ever
 * taking the same row. The queue job id is the row id, so if the process dies after enqueueing but before the
 * status update commits, the next pass enqueues the same id again and the queue ignores the duplicate.
 */
export async function relayOnce(pool: Pool, enqueue: (rows: OutboxRow[]) => Promise<void>, batch = 50): Promise<number> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const { rows } = await client.query<OutboxRow>(
      `SELECT id, type, payload FROM outbox_events
       WHERE status = 'PENDING' AND available_at <= now()
       ORDER BY created_at, id LIMIT $1 FOR UPDATE SKIP LOCKED`,
      [batch],
    );
    if (rows.length > 0) {
      await enqueue(rows);
      await client.query(`UPDATE outbox_events SET status = 'DISPATCHED', updated_at = now() WHERE id = ANY($1::uuid[])`, [rows.map((r) => r.id)]);
    }
    await client.query('COMMIT');
    return rows.length;
  } catch (e) {
    await client.query('ROLLBACK').catch(() => undefined);
    throw e;
  } finally {
    client.release();
  }
}

/** Events handed to the queue but never finished (queue wiped, worker killed) go back to PENDING. */
export async function requeueStale(pool: Pool, olderThanSeconds: number): Promise<number> {
  const r = await pool.query(
    `UPDATE outbox_events SET status = 'PENDING', updated_at = now()
     WHERE status = 'DISPATCHED' AND updated_at < now() - make_interval(secs => $1)`,
    [olderThanSeconds],
  );
  return r.rowCount ?? 0;
}

export async function markProcessed(pool: Pool, id: string, attempts: number) {
  await pool.query(`UPDATE outbox_events SET status = 'PROCESSED', attempts = $2, last_error = NULL, updated_at = now() WHERE id = $1`, [id, attempts]);
}

export async function markFailed(pool: Pool, id: string, attempts: number, error: string) {
  await pool.query(`UPDATE outbox_events SET status = 'FAILED', attempts = $2, last_error = $3, updated_at = now() WHERE id = $1`, [id, attempts, error.slice(0, 500)]);
}
