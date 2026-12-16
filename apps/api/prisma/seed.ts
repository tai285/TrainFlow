import { resolve } from 'node:path';
import { config } from 'dotenv';
import * as argon2 from 'argon2';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../src/generated/client.js';
import {
  PERMISSIONS,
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
  { email: 'admin@trainflow.test', fullName: 'Alice Admin', role: 'ADMIN' },
  { email: 'ops@trainflow.test', fullName: 'Omar Operations', role: 'OPERATIONS' },
  { email: 'manager@trainflow.test', fullName: 'Mei Manager', role: 'MANAGER' },
  { email: 'finance@trainflow.test', fullName: 'Farid Finance', role: 'FINANCE' },
  { email: 'trainer@trainflow.test', fullName: 'Tina Trainer', role: 'TRAINER' },
];

// Idempotent: safe to run many times (upserts, not inserts).
async function main() {
  for (const key of PERMISSIONS) {
    await prisma.permission.upsert({
      where: { key },
      update: {},
      create: { key },
    });
  }

  for (const name of ROLE_NAMES) {
    const role = await prisma.role.upsert({
      where: { name },
      update: {},
      create: { name },
    });
    const perms = await prisma.permission.findMany({
      where: { key: { in: [...ROLE_PERMISSIONS[name]] } },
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
      update: {},
      create: { email: u.email, fullName: u.fullName, passwordHash, roleId: role.id },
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
