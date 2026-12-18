import type { AuthUser } from '../auth/auth.types.js';
import { UsersService } from './users.service.js';

const sa: AuthUser = { id: 'actor', email: 'a@x', fullName: 'A', role: 'SUPER_ADMIN', permissions: [] };
const row = (role: string) => ({ id: 'target', email: 't@x', fullName: 'T', isActive: true, createdAt: new Date(), role: { name: role } });

// Fake Prisma: just enough surface for setActive, counting the *other* active super admins.
function service(otherActiveSuperAdmins: number) {
  const tx = {
    $queryRaw: vi.fn().mockResolvedValue([]),
    user: {
      findUnique: vi.fn().mockResolvedValue(row('SUPER_ADMIN')),
      count: vi.fn().mockResolvedValue(otherActiveSuperAdmins),
      update: vi.fn().mockResolvedValue({ ...row('SUPER_ADMIN'), isActive: false }),
    },
    session: { deleteMany: vi.fn() },
  };
  const prisma = { $transaction: (fn: (t: typeof tx) => unknown) => fn(tx) };
  const audit = { record: vi.fn() };
  return { svc: new UsersService(prisma as never, audit as never), tx, audit };
}

describe('UsersService last super admin rule', () => {
  it('refuses to deactivate the only active super admin', async () => {
    const { svc, tx, audit } = service(0);
    await expect(svc.setActive('target', false, sa)).rejects.toMatchObject({ response: { code: 'LAST_SUPER_ADMIN' } });
    expect(tx.user.update).not.toHaveBeenCalled();
    expect(audit.record).not.toHaveBeenCalled();
  });

  it('allows it when another active super admin remains, signs them out and audits it', async () => {
    const { svc, tx, audit } = service(1);
    await svc.setActive('target', false, sa);
    expect(tx.session.deleteMany).toHaveBeenCalledWith({ where: { userId: 'target' } });
    expect(audit.record).toHaveBeenCalledOnce();
  });

  it('refuses to demote the only active super admin', async () => {
    const { svc, tx } = service(0);
    tx.user.findUnique.mockResolvedValue(row('SUPER_ADMIN'));
    await expect(svc.update('target', { role: 'ADMIN' }, sa)).rejects.toMatchObject({ response: { code: 'LAST_SUPER_ADMIN' } });
  });
});
