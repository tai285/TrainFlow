import { ForbiddenException, type ExecutionContext } from '@nestjs/common';
import type { Reflector } from '@nestjs/core';
import { PermissionsGuard } from './permissions.guard.js';
import { ROLE_PERMISSIONS } from './permissions.js';

function ctxWith(user: { permissions: string[] } | undefined): ExecutionContext {
  return {
    getHandler: () => undefined,
    getClass: () => undefined,
    switchToHttp: () => ({ getRequest: () => ({ user }) }),
  } as unknown as ExecutionContext;
}

function guardRequiring(required: string[] | undefined) {
  const reflector = { getAllAndOverride: vi.fn().mockReturnValue(required) } as unknown as Reflector;
  return new PermissionsGuard(reflector);
}

describe('PermissionsGuard', () => {
  it('allows routes that declare no required permission', () => {
    expect(guardRequiring(undefined).canActivate(ctxWith(undefined))).toBe(true);
  });

  it('allows a user holding every required permission', () => {
    const guard = guardRequiring(['invoice:read']);
    const user = { permissions: [...ROLE_PERMISSIONS.FINANCE] };
    expect(guard.canActivate(ctxWith(user))).toBe(true);
  });

  it('rejects a trainer on an invoice route', () => {
    const guard = guardRequiring(['invoice:read']);
    const user = { permissions: [...ROLE_PERMISSIONS.TRAINER] };
    expect(() => guard.canActivate(ctxWith(user))).toThrow(ForbiddenException);
  });

  it('requires ALL listed permissions, not just one', () => {
    const guard = guardRequiring(['invoice:read', 'user:manage']);
    const user = { permissions: [...ROLE_PERMISSIONS.FINANCE] };
    expect(() => guard.canActivate(ctxWith(user))).toThrow(ForbiddenException);
  });

  it('rejects when there is no user on the request', () => {
    expect(() => guardRequiring(['invoice:read']).canActivate(ctxWith(undefined))).toThrow(
      ForbiddenException,
    );
  });
});

describe('role matrix (business rules)', () => {
  it('only administrators can manage users', () => {
    for (const [role, perms] of Object.entries(ROLE_PERMISSIONS)) {
      expect(perms.includes('user:manage')).toBe(role === 'ADMIN' || role === 'SUPER_ADMIN');
    }
  });

  it('only OPERATIONS, MANAGER and admins can decide approvals', () => {
    for (const [role, perms] of Object.entries(ROLE_PERMISSIONS)) {
      expect(perms.includes('approval:decide')).toBe(['SUPER_ADMIN', 'ADMIN', 'MANAGER', 'OPERATIONS'].includes(role));
    }
  });

  it('every role can open the dashboard it lands on after login', () => {
    for (const perms of Object.values(ROLE_PERMISSIONS)) {
      expect(perms).toContain('dashboard:read');
    }
  });

  it('TRAINER has no finance or company access', () => {
    const t = ROLE_PERMISSIONS.TRAINER;
    expect(t.some((p) => p.startsWith('invoice') || p.startsWith('payment') || p.startsWith('company'))).toBe(false);
  });
});

describe('system settings', () => {
  it('only SUPER_ADMIN holds system:manage', () => {
    for (const [role, perms] of Object.entries(ROLE_PERMISSIONS)) {
      expect(perms.includes('system:manage')).toBe(role === 'SUPER_ADMIN');
    }
  });
});
