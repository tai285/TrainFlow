import { createHash, randomBytes } from 'node:crypto';
import { Injectable, UnauthorizedException } from '@nestjs/common';
import * as argon2 from 'argon2';
import { PrismaService } from '../database/prisma.service.js';
import { SESSION_TTL_MS, type AuthUser } from './auth.types.js';

const sha256 = (value: string) => createHash('sha256').update(value).digest('hex');

// Verified against when the email doesn't exist, so "unknown email" and
// "wrong password" take the same time (prevents user enumeration by timing).
const DUMMY_HASH = argon2.hash('not-a-real-password', { type: argon2.argon2id });

@Injectable()
export class AuthService {
  constructor(private readonly prisma: PrismaService) {}

  async login(emailInput: string, password: string) {
    const email = emailInput.trim().toLowerCase();
    const user = await this.prisma.user.findUnique({ where: { email } });

    const hash = user?.passwordHash ?? (await DUMMY_HASH);
    const passwordOk = await argon2.verify(hash, password).catch(() => false);

    // One generic message for every failure: never reveal which part was wrong.
    if (!user || !passwordOk || !user.isActive) {
      throw new UnauthorizedException({
        code: 'INVALID_CREDENTIALS',
        message: 'Invalid email or password',
      });
    }

    // The cookie holds a random token; the database holds only its hash.
    const token = randomBytes(32).toString('base64url');
    const expiresAt = new Date(Date.now() + SESSION_TTL_MS);
    await this.prisma.session.create({
      data: { tokenHash: sha256(token), userId: user.id, expiresAt },
    });

    const authUser = await this.validateSession(token);
    return { token, expiresAt, user: authUser as AuthUser };
  }

  async logout(token: string) {
    await this.prisma.session.deleteMany({ where: { tokenHash: sha256(token) } });
  }

  // Changing the password signs out every other device; the current session stays.
  async changePassword(userId: string, currentToken: string, current: string, next: string) {
    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    const ok = user ? await argon2.verify(user.passwordHash, current).catch(() => false) : false;
    if (!user || !ok) {
      throw new UnauthorizedException({ code: 'INVALID_CREDENTIALS', message: 'Current password is incorrect' });
    }
    const passwordHash = await argon2.hash(next, { type: argon2.argon2id });
    await this.prisma.$transaction(async (tx) => {
      await tx.user.update({ where: { id: userId }, data: { passwordHash } });
      await tx.session.deleteMany({ where: { userId, tokenHash: { not: sha256(currentToken) } } });
    });
  }

  // Returns the user for a valid, unexpired session of an active account, else null.
  async validateSession(token: string): Promise<AuthUser | null> {
    const session = await this.prisma.session.findUnique({
      where: { tokenHash: sha256(token) },
      include: {
        user: {
          include: { role: { include: { permissions: { include: { permission: true } } } } },
        },
      },
    });

    if (!session || session.expiresAt <= new Date() || !session.user.isActive) {
      return null;
    }

    const { user } = session;
    return {
      id: user.id,
      email: user.email,
      fullName: user.fullName,
      role: user.role.name,
      permissions: user.role.permissions.map((rp) => rp.permission.key),
    };
  }
}
