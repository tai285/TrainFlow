import { resolve } from 'node:path';
import { config } from 'dotenv';
import * as argon2 from 'argon2';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../src/generated/client.js';
import {
  PERMISSIONS,
  ROLE_LABELS,
  ROLE_NAMES,
  ROLE_PERMISSIONS,
  type RoleName,
} from '../src/auth/permissions.js';

config({ path: resolve(import.meta.dirname, '../../../.env'), quiet: true });

const prisma = new PrismaClient({
  adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL }),
});

// Demo-only credentials for local development. Never use these anywhere real.
const DEMO_PASSWORD = 'TrainFlow-Demo-1';
const DEMO_USERS: { email: string; fullName: string; role: RoleName }[] = [
  { email: 'superadmin@trainflow.test', fullName: 'Sam Superadmin', role: 'SUPER_ADMIN' },
  { email: 'admin@trainflow.test', fullName: 'Alice Admin', role: 'ADMIN' },
  { email: 'ops@trainflow.test', fullName: 'Omar Operations', role: 'OPERATIONS' },
  { email: 'manager@trainflow.test', fullName: 'Mei Manager', role: 'MANAGER' },
  { email: 'finance@trainflow.test', fullName: 'Farid Finance', role: 'FINANCE' },
  { email: 'trainer@trainflow.test', fullName: 'Tina Trainer', role: 'TRAINER' },
];

// Idempotent: safe to run many times. Role permissions are synced EXACTLY,
// so removing a permission from permissions.ts removes it from the database too.
async function main() {
  for (const key of PERMISSIONS) {
    await prisma.permission.upsert({ where: { key }, update: {}, create: { key } });
  }

  for (const name of ROLE_NAMES) {
    const role = await prisma.role.upsert({
      where: { name },
      update: { description: ROLE_LABELS[name] },
      create: { name, description: ROLE_LABELS[name] },
    });
    const perms = await prisma.permission.findMany({
      where: { key: { in: [...ROLE_PERMISSIONS[name]] } },
    });
    await prisma.rolePermission.deleteMany({
      where: { roleId: role.id, permissionId: { notIn: perms.map((p) => p.id) } },
    });
    await prisma.rolePermission.createMany({
      data: perms.map((p) => ({ roleId: role.id, permissionId: p.id })),
      skipDuplicates: true,
    });
  }

  const passwordHash = await argon2.hash(DEMO_PASSWORD, { type: argon2.argon2id });
  for (const u of DEMO_USERS) {
    const role = await prisma.role.findUniqueOrThrow({ where: { name: u.role } });
    await prisma.user.upsert({
      where: { email: u.email },
      update: { roleId: role.id },
      create: { email: u.email, fullName: u.fullName, passwordHash, roleId: role.id },
    });
  }

  // The demo trainer login owns a trainer profile (so "my sessions" works).
  const trainerUser = await prisma.user.findUniqueOrThrow({ where: { email: 'trainer@trainflow.test' } });
  const hasProfile = await prisma.trainer.findUnique({ where: { userId: trainerUser.id } });
  if (!hasProfile) {
    const [{ n }] = await prisma.$queryRaw<{ n: bigint }[]>`SELECT nextval('trainer_ref_seq') AS n`;
    await prisma.trainer.create({
      data: {
        reference: `TRN-${String(n).padStart(6, '0')}`,
        fullName: trainerUser.fullName,
        email: trainerUser.email,
        expertise: ['Microsoft Excel', 'Data Analytics'],
        qualifications: 'Microsoft Certified Trainer (fictional)',
        dailyRateSen: 150000,
        userId: trainerUser.id,
      },
    });
  }

  // Course categories are reference data every environment needs (courses require one).
  for (const name of ['Office Productivity', 'Data & Analytics', 'Leadership & Management', 'Finance & Compliance', 'Workplace Safety']) {
    await prisma.courseCategory.upsert({ where: { name }, update: {}, create: { name } });
  }

  // Default approval chain, only if nobody has configured one yet (never overwrite an admin's choice).
  if ((await prisma.approvalStepTemplate.count()) === 0) {
    await prisma.approvalStepTemplate.createMany({
      data: [
        { stepOrder: 1, name: 'Operations review', roleName: 'OPERATIONS' },
        { stepOrder: 2, name: 'Manager approval', roleName: 'MANAGER' },
      ],
    });
  }

  console.log(
    `Seeded ${PERMISSIONS.length} permissions, ${ROLE_NAMES.length} roles, ${DEMO_USERS.length} demo users.`,
  );
}

main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
