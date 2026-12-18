import type { Collection, Db } from 'mongodb';
import type { Pool } from 'pg';

/** One line of the activity feed, as stored in MongoDB. `_id` is the audit log id, which makes projecting idempotent. */
export interface ActivityDoc {
  _id: string;
  at: Date;
  actorId: string | null;
  actorName: string;
  action: string;
  entity: string;
  entityId: string;
  summary: string;
}

export const ACTIVITY = 'activity';
const STATE = 'projection_state';
const STATE_ID = 'activity';
const NIL_UUID = '00000000-0000-0000-0000-000000000000';

const words = (s: string) => s.replace(/([a-z0-9])([A-Z])/g, '$1 $2').replace(/_/g, ' ').toLowerCase();
const withArticle = (noun: string) => `${/^[aeiou]/.test(noun) ? 'an' : 'a'} ${noun}`;

// {a} stands for "a company", "an invoice", ... and {e} for the bare name. Unknown actions fall back to the action
// name, so a new kind of event is shown (in plainer words) instead of being dropped.
const PHRASES: Record<string, string> = {
  CREATE: 'created {a}', UPDATE: 'updated {a}', ARCHIVE: 'archived {a}', RESTORE: 'restored {a}', CANCEL: 'cancelled {a}',
  SUBMIT: 'submitted {a}', APPROVE: 'approved {a}', REJECT: 'rejected {a}', SCHEDULE: 'scheduled {a}', ISSUE: 'issued {a}',
  REVOKE: 'revoked {a}', VOID: 'voided {a}', ACTIVATE: 'activated {a}', DEACTIVATE: 'deactivated {a}', ACCEPT: 'accepted {a}',
  CONFIGURE: 'changed the {e}', STATUS_CHANGE: 'changed the status of {a}',
  ENROL: 'enrolled a participant', WAITLIST: 'put a participant on the waiting list', PROMOTE: 'moved a participant off the waiting list',
  ATTENDANCE_MARKED: 'marked attendance', ATTENDANCE_CORRECTED: 'corrected attendance',
  PAYMENT_RECORDED: 'recorded a payment', PAYMENT_REVERSED: 'reversed a payment',
  CONTACT_ADDED: 'added a contact', CONTACT_UPDATED: 'updated a contact', CONTACT_REMOVED: 'removed a contact',
  TRAINER_ASSIGNED: 'assigned a trainer', UNAVAILABILITY_ADDED: 'recorded trainer unavailability', PASSWORD_RESET: 'reset a password',
  EXTRACT: 'analysed a client email', EXTRACT_FAILED: 'could not analyse a client email', ASK: 'asked the assistant a question',
};

/** "Alice Admin created a company" from the raw audit fields. Never includes before/after contents, which can hold personal data. */
export function summarise(actorName: string, action: string, entity: string): string {
  const e = words(entity);
  const phrase = (PHRASES[action] ?? `${words(action)} ${e}`).replace('{a}', withArticle(e)).replace('{e}', e);
  return `${actorName} ${phrase}`;
}

/** Indexes that match how the feed is read: newest first, optionally narrowed to one record, one kind, or one person. */
export async function ensureActivityIndexes(db: Db) {
  const c = db.collection<ActivityDoc>(ACTIVITY);
  await c.createIndex({ at: -1, _id: -1 });
  await c.createIndex({ entity: 1, entityId: 1, at: -1, _id: -1 });
  await c.createIndex({ entity: 1, at: -1, _id: -1 });
  await c.createIndex({ actorId: 1, at: -1 });
}

interface AuditRow {
  id: string;
  created_at: Date;
  user_id: string | null;
  full_name: string | null;
  action: string;
  entity: string;
  entity_id: string;
}

/**
 * Copies audit_logs rows into MongoDB, oldest first, and remembers how far it got.
 *
 * Postgres is the record of truth; this feed is a rebuildable copy shaped for fast reads. Two things keep it correct:
 * - Upserts by audit id, so re-reading a row never creates a duplicate.
 * - `overlapMs`: a transaction that started earlier can commit after a later one, so its row appears behind the
 *   checkpoint. A periodic pass that re-reads the last few minutes picks those up.
 */
export async function projectOnce(
  pool: Pool,
  db: Db,
  opts: { batch?: number; overlapMs?: number } = {},
): Promise<number> {
  const { batch = 500, overlapMs = 0 } = opts;
  const state = db.collection<{ _id: string; at: Date }>(STATE);
  const activity: Collection<ActivityDoc> = db.collection(ACTIVITY);

  const saved = await state.findOne({ _id: STATE_ID });
  const checkpoint = saved?.at ?? new Date(0);
  let cursorAt = new Date(Math.max(0, checkpoint.getTime() - overlapMs));
  let cursorId = NIL_UUID;
  let newest = checkpoint;
  let written = 0;

  for (;;) {
    const { rows } = await pool.query<AuditRow>(
      `SELECT a.id, a.created_at, a.user_id, u.full_name, a.action, a.entity, a.entity_id
       FROM audit_logs a LEFT JOIN users u ON u.id = a.user_id
       WHERE (a.created_at, a.id) > ($1::timestamptz, $2::uuid)
       ORDER BY a.created_at, a.id LIMIT $3`,
      [cursorAt, cursorId, batch],
    );
    if (rows.length === 0) break;
    const docs: ActivityDoc[] = rows.map((r) => {
      const actorName = r.full_name ?? 'System';
      return {
        _id: r.id, at: r.created_at, actorId: r.user_id, actorName,
        action: r.action, entity: r.entity, entityId: r.entity_id,
        summary: summarise(actorName, r.action, r.entity),
      };
    });
    const res = await activity.bulkWrite(
      docs.map((d) => ({ updateOne: { filter: { _id: d._id }, update: { $setOnInsert: d }, upsert: true } })),
      { ordered: false },
    );
    written += res.upsertedCount;
    const last = rows[rows.length - 1]!;
    cursorAt = last.created_at;
    cursorId = last.id;
    if (last.created_at > newest) newest = last.created_at;
    if (rows.length < batch) break;
  }

  if (newest > checkpoint) await state.updateOne({ _id: STATE_ID }, { $set: { at: newest } }, { upsert: true });
  return written; // only rows that were new to the feed
}
