import { Injectable } from '@nestjs/common';
import type { Prisma } from '../generated/client.js';

export interface AuditEntry {
  userId: string;
  action: string; // CREATE, UPDATE, ARCHIVE, RESTORE, CONTACT_ADDED ...
  entity: string; // "Company"
  entityId: string;
  before?: Record<string, unknown> | null;
  after?: Record<string, unknown> | null;
}

// Append-only: this service only inserts. The database also rejects UPDATE/DELETE
// on audit_logs (trigger), so even a bug here cannot rewrite history.
@Injectable()
export class AuditService {
  // Takes the caller's transaction client so the audit row commits or rolls back
  // together with the change it describes. No change without a log, no log without a change.
  async record(tx: Prisma.TransactionClient, entry: AuditEntry) {
    await tx.auditLog.create({
      data: {
        userId: entry.userId,
        action: entry.action,
        entity: entry.entity,
        entityId: entry.entityId,
        before: (entry.before ?? undefined) as Prisma.InputJsonValue | undefined,
        after: (entry.after ?? undefined) as Prisma.InputJsonValue | undefined,
      },
    });
  }
}
