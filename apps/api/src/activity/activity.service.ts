import { Injectable } from '@nestjs/common';
import type { Filter } from 'mongodb';
import type { ActivityQuery } from './activity.schemas.js';
import { MongoService } from './mongo.service.js';

/** One line of the feed. Written by the worker from audit_logs; `_id` is the audit log id, so projecting twice is harmless. */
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

export const ACTIVITY_COLLECTION = 'activity';

@Injectable()
export class ActivityService {
  constructor(private readonly mongo: MongoService) {}

  async list(q: ActivityQuery) {
    const db = await this.mongo.db();
    const filter: Filter<ActivityDoc> = {};
    if (q.entity) filter.entity = q.entity;
    if (q.entityId) filter.entityId = q.entityId;
    if (q.before) {
      const [ms, id] = [Number(q.before.split('.')[0]), q.before.slice(q.before.indexOf('.') + 1)];
      const at = new Date(ms);
      // Keyset paging: stable even when new events arrive while the reader pages back through history.
      filter.$or = [{ at: { $lt: at } }, { at, _id: { $lt: id } }];
    }
    // Fetch one extra row to know whether another page exists without a second count query.
    const rows = await db
      .collection<ActivityDoc>(ACTIVITY_COLLECTION)
      .find(filter)
      .sort({ at: -1, _id: -1 })
      .limit(q.limit + 1)
      .toArray();
    const page = rows.slice(0, q.limit);
    const last = page[page.length - 1];
    return {
      items: page.map((d) => ({
        id: d._id,
        at: d.at,
        actorName: d.actorName,
        action: d.action,
        entity: d.entity,
        entityId: d.entityId,
        summary: d.summary,
      })),
      nextCursor: rows.length > q.limit && last ? `${last.at.getTime()}.${last._id}` : null,
    };
  }
}
