import { resolve } from 'node:path';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { config } from 'dotenv';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { AppModule } from '../src/app.module.js';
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
