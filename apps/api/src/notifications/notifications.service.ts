import { Injectable, NotFoundException } from '@nestjs/common';
import type { AuthUser } from '../auth/auth.types.js';
import { pageMeta } from '../common/pagination.js';
import { PrismaService } from '../database/prisma.service.js';
import type { Prisma } from '../generated/client.js';

type Db = Prisma.TransactionClient;

export interface NotificationInput {
  type: string;
  title: string;
  body?: string | null;
  link?: string | null;
}

@Injectable()
export class NotificationsService {
  constructor(private readonly prisma: PrismaService) {}

  // Called inside the caller's transaction: the notification commits or rolls back with the event itself.
  async notify(tx: Db, userIds: string[], n: NotificationInput) {
    const ids = [...new Set(userIds)];
    if (ids.length === 0) return;
    // One statement that only targets users that still exist and are active, so a person removed or
    // deactivated a moment ago can never turn the real event (an approval, say) into an error.
    await tx.$executeRaw`
      INSERT INTO notifications (id, user_id, type, title, body, link)
      SELECT gen_random_uuid(), u.id, ${n.type}, ${n.title}, ${n.body ?? null}, ${n.link ?? null}
      FROM users u WHERE u.id = ANY(${ids}::uuid[]) AND u.is_active`;
    // The email copy goes through the transactional outbox: it exists if and only if this transaction commits,
    // and the worker (not this request) talks to the mail system, so a slow or broken mail server never blocks an approval.
    await tx.$executeRaw`
      INSERT INTO outbox_events (id, type, payload)
      SELECT gen_random_uuid(), 'email.send',
        jsonb_build_object('to', u.email, 'subject', ${n.title}::text, 'body', ${n.body ?? ''}::text, 'link', ${n.link ?? null}::text)
      FROM users u WHERE u.id = ANY(${ids}::uuid[]) AND u.is_active`;
  }

  /** Active users holding any of the given roles, minus the people who should not be told. */
  async usersWithRoles(tx: Db, roleNames: string[], exclude: string[] = []) {
    const users = await tx.user.findMany({
      where: { isActive: true, role: { name: { in: roleNames } }, id: { notIn: exclude } },
      select: { id: true },
    });
    return users.map((u) => u.id);
  }

  // Everything below is scoped to the caller: nobody can read or mark someone else's notifications.
  async list(user: AuthUser, q: { page: number; pageSize: number; unread?: boolean }) {
    const where: Prisma.NotificationWhereInput = { userId: user.id, ...(q.unread ? { readAt: null } : {}) };
    const [total, items] = await Promise.all([
      this.prisma.notification.count({ where }),
      this.prisma.notification.findMany({
        where,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        skip: (q.page - 1) * q.pageSize,
        take: q.pageSize,
        select: { id: true, type: true, title: true, body: true, link: true, createdAt: true, readAt: true },
      }),
    ]);
    return { items, meta: pageMeta(q.page, q.pageSize, total) };
  }

  async unreadCount(user: AuthUser) {
    return { count: await this.prisma.notification.count({ where: { userId: user.id, readAt: null } }) };
  }

  async markRead(user: AuthUser, id: string) {
    // userId in the filter is what stops one person marking another's notification.
    const r = await this.prisma.notification.updateMany({ where: { id, userId: user.id, readAt: null }, data: { readAt: new Date() } });
    if (r.count === 0) {
      const exists = await this.prisma.notification.findFirst({ where: { id, userId: user.id }, select: { id: true } });
      if (!exists) throw new NotFoundException({ code: 'NOTIFICATION_NOT_FOUND', message: 'Notification not found' });
    }
    return this.unreadCount(user);
  }

  async markAllRead(user: AuthUser) {
    await this.prisma.notification.updateMany({ where: { userId: user.id, readAt: null }, data: { readAt: new Date() } });
    return { count: 0 };
  }
}
