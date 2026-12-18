import { randomBytes } from 'node:crypto';
import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import * as argon2 from 'argon2';
import { AuditService } from '../audit/audit.service.js';
import type { AuthUser } from '../auth/auth.types.js';
import { uniqueViolation } from '../common/db-errors.js';
import { pageMeta } from '../common/pagination.js';
import { PrismaService } from '../database/prisma.service.js';
import type { Prisma } from '../generated/client.js';
import type { CreateUserDto, ListUsersQuery, UpdateUserDto } from './users.schemas.js';

type Db = Prisma.TransactionClient;

const select = { id: true, email: true, fullName: true, isActive: true, createdAt: true, role: { select: { name: true } } } as const;
type Row = Prisma.UserGetPayload<{ select: typeof select }>;
const view = (u: Row) => ({ id: u.id, email: u.email, fullName: u.fullName, role: u.role.name, isActive: u.isActive, createdAt: u.createdAt });

const notFound = () => new NotFoundException({ code: 'USER_NOT_FOUND', message: 'User not found' });
const forbidden = (message: string) => new ForbiddenException({ code: 'FORBIDDEN', message });
const rule = (code: string, message: string) => new ConflictException({ code, message });

// A temporary password is shown once to the administrator and never stored in clear text.
const temporaryPassword = () => randomBytes(12).toString('base64url');

@Injectable()
export class UsersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  async list(q: ListUsersQuery) {
    const where: Prisma.UserWhereInput = {
      ...(q.role ? { role: { name: q.role } } : {}),
      ...(q.status ? { isActive: q.status === 'active' } : {}),
      ...(q.search ? { OR: [{ email: { contains: q.search, mode: 'insensitive' } }, { fullName: { contains: q.search, mode: 'insensitive' } }] } : {}),
    };
    const [total, rows] = await Promise.all([
      this.prisma.user.count({ where }),
      this.prisma.user.findMany({ where, select, orderBy: [{ fullName: 'asc' }, { id: 'asc' }], skip: (q.page - 1) * q.pageSize, take: q.pageSize }),
    ]);
    return { items: rows.map(view), meta: pageMeta(q.page, q.pageSize, total) };
  }

  async get(id: string) {
    const u = await this.prisma.user.findUnique({ where: { id }, select });
    if (!u) throw notFound();
    return view(u);
  }

  // Only a super admin may touch super admin accounts or hand out that role.
  private guardSuperAdmin(actor: AuthUser, targetRole: string, newRole?: string) {
    if (actor.role !== 'SUPER_ADMIN' && (targetRole === 'SUPER_ADMIN' || newRole === 'SUPER_ADMIN')) {
      throw forbidden('Only a super admin can manage super admin accounts');
    }
  }

  // Serialises changes to super admins so two simultaneous demotions can never remove the last one.
  private async assertNotLastSuperAdmin(tx: Db, userId: string) {
    await tx.$queryRaw`SELECT u.id FROM users u JOIN roles r ON r.id = u.role_id WHERE r.name = 'SUPER_ADMIN' AND u.is_active ORDER BY u.id FOR UPDATE`;
    const others = await tx.user.count({ where: { id: { not: userId }, isActive: true, role: { name: 'SUPER_ADMIN' } } });
    if (others === 0) throw rule('LAST_SUPER_ADMIN', 'There must always be at least one active super admin');
  }

  async create(dto: CreateUserDto, actor: AuthUser) {
    this.guardSuperAdmin(actor, '', dto.role);
    const role = await this.prisma.role.findUnique({ where: { name: dto.role } });
    if (!role) throw new BadRequestException({ code: 'VALIDATION_ERROR', message: 'Unknown role', details: [{ path: 'role', message: 'Unknown role' }] });
    const password = temporaryPassword();
    const passwordHash = await argon2.hash(password, { type: argon2.argon2id });
    try {
      const user = await this.prisma.$transaction(async (tx) => {
        const u = await tx.user.create({
          data: { email: dto.email.trim().toLowerCase(), fullName: dto.fullName, passwordHash, roleId: role.id },
          select,
        });
        await this.audit.record(tx, { userId: actor.id, action: 'CREATE', entity: 'User', entityId: u.id, after: { email: u.email, role: u.role.name } });
        return u;
      });
      return { ...view(user), temporaryPassword: password };
    } catch (e) {
      throw uniqueViolation(e, 'EMAIL_TAKEN', 'A user with this email already exists');
    }
  }

  async update(id: string, dto: UpdateUserDto, actor: AuthUser) {
    return this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM users WHERE id = ${id}::uuid FOR UPDATE`;
      const before = await tx.user.findUnique({ where: { id }, select });
      if (!before) throw notFound();
      this.guardSuperAdmin(actor, before.role.name, dto.role);
      const roleChange = dto.role !== undefined && dto.role !== before.role.name;
      if (roleChange && id === actor.id) throw rule('SELF_CHANGE', 'You cannot change your own role');
      if (roleChange && before.role.name === 'SUPER_ADMIN' && before.isActive) await this.assertNotLastSuperAdmin(tx, id);
      const role = roleChange ? await tx.role.findUnique({ where: { name: dto.role! } }) : null;
      const after = await tx.user.update({
        where: { id },
        data: { ...(dto.fullName !== undefined ? { fullName: dto.fullName } : {}), ...(role ? { roleId: role.id } : {}) },
        select,
      });
      await this.audit.record(tx, {
        userId: actor.id, action: 'UPDATE', entity: 'User', entityId: id,
        before: { fullName: before.fullName, role: before.role.name }, after: { fullName: after.fullName, role: after.role.name },
      });
      return view(after);
    });
  }

  async setActive(id: string, active: boolean, actor: AuthUser) {
    return this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM users WHERE id = ${id}::uuid FOR UPDATE`;
      const before = await tx.user.findUnique({ where: { id }, select });
      if (!before) throw notFound();
      this.guardSuperAdmin(actor, before.role.name);
      if (before.isActive === active) return view(before); // already in that state: nothing to change or log
      if (!active && id === actor.id) throw rule('SELF_CHANGE', 'You cannot deactivate your own account');
      if (!active && before.role.name === 'SUPER_ADMIN') await this.assertNotLastSuperAdmin(tx, id);
      const after = await tx.user.update({ where: { id }, data: { isActive: active }, select });
      // A deactivated person is signed out everywhere immediately.
      if (!active) await tx.session.deleteMany({ where: { userId: id } });
      await this.audit.record(tx, { userId: actor.id, action: active ? 'ACTIVATE' : 'DEACTIVATE', entity: 'User', entityId: id, before: { isActive: before.isActive }, after: { isActive: active } });
      return view(after);
    });
  }

  async resetPassword(id: string, actor: AuthUser) {
    const password = temporaryPassword();
    const passwordHash = await argon2.hash(password, { type: argon2.argon2id });
    await this.prisma.$transaction(async (tx) => {
      const target = await tx.user.findUnique({ where: { id }, select });
      if (!target) throw notFound();
      this.guardSuperAdmin(actor, target.role.name);
      await tx.user.update({ where: { id }, data: { passwordHash } });
      await tx.session.deleteMany({ where: { userId: id } });
      await this.audit.record(tx, { userId: actor.id, action: 'PASSWORD_RESET', entity: 'User', entityId: id }); // never logs the password
    });
    return { temporaryPassword: password };
  }
}
