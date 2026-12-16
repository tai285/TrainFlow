import { UnauthorizedException } from '@nestjs/common';
import * as argon2 from 'argon2';
import type { PrismaService } from '../database/prisma.service.js';
import { AuthService } from './auth.service.js';

describe('AuthService.login', () => {
  let passwordHash: string;
  const prisma = {
    user: { findUnique: vi.fn() },
    session: { create: vi.fn(), findUnique: vi.fn(), deleteMany: vi.fn() },
  };
  let service: AuthService;

  beforeAll(async () => {
    passwordHash = await argon2.hash('correct-password', { type: argon2.argon2id });
  });

  beforeEach(() => {
    vi.resetAllMocks();
    service = new AuthService(prisma as unknown as PrismaService);
  });

  const userRow = (over: Record<string, unknown> = {}) => ({
    id: 'u1',
    email: 'a@b.test',
    passwordHash,
    isActive: true,
    ...over,
  });

  it('rejects an unknown email with the generic error', async () => {
    prisma.user.findUnique.mockResolvedValue(null);
    await expect(service.login('nobody@x.test', 'whatever')).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
    expect(prisma.session.create).not.toHaveBeenCalled();
  });

  it('rejects a wrong password', async () => {
    prisma.user.findUnique.mockResolvedValue(userRow());
    await expect(service.login('a@b.test', 'wrong')).rejects.toBeInstanceOf(UnauthorizedException);
    expect(prisma.session.create).not.toHaveBeenCalled();
  });

  it('rejects an inactive account even with the right password', async () => {
    prisma.user.findUnique.mockResolvedValue(userRow({ isActive: false }));
    await expect(service.login('a@b.test', 'correct-password')).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
    expect(prisma.session.create).not.toHaveBeenCalled();
  });

  it('gives the same error message for every failure kind', async () => {
    prisma.user.findUnique.mockResolvedValueOnce(null);
    const unknown = await service.login('n@x.test', 'x').catch((e: UnauthorizedException) => e.message);
    prisma.user.findUnique.mockResolvedValueOnce(userRow());
    const wrong = await service.login('a@b.test', 'x').catch((e: UnauthorizedException) => e.message);
    expect(unknown).toBe(wrong);
  });

  it('normalises the email to lowercase before lookup', async () => {
    prisma.user.findUnique.mockResolvedValue(null);
    await service.login('  Admin@TrainFlow.TEST ', 'x').catch(() => undefined);
    expect(prisma.user.findUnique).toHaveBeenCalledWith({ where: { email: 'admin@trainflow.test' } });
  });
});

describe('AuthService.validateSession', () => {
  const prisma = { session: { findUnique: vi.fn() } };
  const service = new AuthService(prisma as unknown as PrismaService);

  const sessionRow = (over: Record<string, unknown> = {}, userOver: Record<string, unknown> = {}) => ({
    expiresAt: new Date(Date.now() + 60_000),
    user: {
      id: 'u1',
      email: 'a@b.test',
      fullName: 'A B',
      isActive: true,
      role: { name: 'TRAINER', permissions: [{ permission: { key: 'session:read' } }] },
      ...userOver,
    },
    ...over,
  });

  it('returns null for an unknown token', async () => {
    prisma.session.findUnique.mockResolvedValue(null);
    expect(await service.validateSession('nope')).toBeNull();
  });

  it('returns null for an expired session', async () => {
    prisma.session.findUnique.mockResolvedValue(sessionRow({ expiresAt: new Date(Date.now() - 1) }));
    expect(await service.validateSession('t')).toBeNull();
  });

  it('returns null when the account was deactivated after login', async () => {
    prisma.session.findUnique.mockResolvedValue(sessionRow({}, { isActive: false }));
    expect(await service.validateSession('t')).toBeNull();
  });

  it('maps a valid session to the auth user with permissions', async () => {
    prisma.session.findUnique.mockResolvedValue(sessionRow());
    expect(await service.validateSession('t')).toEqual({
      id: 'u1',
      email: 'a@b.test',
      fullName: 'A B',
      role: 'TRAINER',
      permissions: ['session:read'],
    });
  });
});
