import { resolve } from 'node:path';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { config } from 'dotenv';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { AppModule } from '../src/app.module.js';
import type { PrismaService } from '../src/database/prisma.service.js';
import { configureApp } from '../src/app.setup.js';

config({ path: resolve(import.meta.dirname, '../../../.env'), quiet: true });

export const DEMO_PASSWORD = 'TrainFlow-Demo-1'; // local seed data (prisma/seed.ts)

export async function createTestApp(): Promise<INestApplication<App>> {
  const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
  const app = moduleRef.createNestApplication<INestApplication<App>>();
  configureApp(app);
  await app.init();
  return app;
}

// A supertest agent that keeps the session cookie, like a browser would.
export async function loginAs(
  app: INestApplication<App>,
  role: 'admin' | 'ops' | 'manager' | 'finance' | 'trainer',
) {
  const agent = request.agent(app.getHttpServer());
  const res = await agent
    .post('/api/v1/auth/login')
    .send({ email: `${role}@trainflow.test`, password: DEMO_PASSWORD });
  if (res.status !== 200) throw new Error(`login as ${role} failed: ${res.status}`);
  return agent;
}

// Removes everything a test's notifications left behind: in-app rows, outbox events and, if a worker happened to be
// running, the emails it "sent". email_log is append-only (trigger), so the guard is lifted for this one transaction.
export async function purgeNotificationTraces(prisma: PrismaService, links: string[]) {
  if (links.length === 0) return;
  await prisma.$transaction(async (tx) => {
    const events = await tx.outboxEvent.findMany({
      where: { OR: links.map((l) => ({ payload: { path: ['link'], equals: l } })) },
      select: { id: true },
    });
    const ids = events.map((e) => e.id);
    await tx.$executeRawUnsafe('ALTER TABLE email_log DISABLE TRIGGER email_log_immutable_trg');
    await tx.emailLog.deleteMany({ where: { outboxEventId: { in: ids } } });
    await tx.$executeRawUnsafe('ALTER TABLE email_log ENABLE TRIGGER email_log_immutable_trg');
    await tx.outboxEvent.deleteMany({ where: { id: { in: ids } } });
    await tx.notification.deleteMany({ where: { link: { in: links } } });
  });
}
