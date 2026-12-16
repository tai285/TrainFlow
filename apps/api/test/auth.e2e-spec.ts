import { resolve } from 'node:path';
import { Controller, Get, type INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { config } from 'dotenv';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import * as argon2 from 'argon2';
import { AppModule } from '../src/app.module.js';
import { configureApp } from '../src/app.setup.js';
import { RequirePermissions } from '../src/common/decorators.js';
import { PrismaService } from '../src/database/prisma.service.js';

config({ path: resolve(import.meta.dirname, '../../../.env'), quiet: true });

// Probe routes that only exist in tests: they let us verify RBAC end to end
// before the real finance/user modules are built.
@Controller('probe')
class ProbeController {
  @Get('invoices')
  @RequirePermissions('invoice:read')
  invoices() {
    return { ok: true };
  }

  @Get('users')
  @RequirePermissions('user:manage')
  users() {
    return { ok: true };
  }
}

const DEMO_PASSWORD = 'TrainFlow-Demo-1'; // from prisma/seed.ts (local demo data)

describe('Auth + RBAC (e2e, real database)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
      controllers: [ProbeController],
    }).compile();
    app = moduleRef.createNestApplication();
    configureApp(app);
    await app.init();
    prisma = app.get(PrismaService);
  });

  afterAll(async () => {
    await prisma.user.deleteMany({ where: { email: 'inactive.e2e@trainflow.test' } });
    await app.close();
  });

  async function loginAs(email: string, password = DEMO_PASSWORD) {
    const agent = request.agent(app.getHttpServer());
    const res = await agent.post('/api/v1/auth/login').send({ email, password });
    return { agent, res };
  }

  describe('login', () => {
    it('succeeds with valid credentials and sets an HTTP-only cookie', async () => {
      const { res } = await loginAs('admin@trainflow.test');
      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.role).toBe('ADMIN');
      expect(res.body.data).not.toHaveProperty('passwordHash');
      const cookie = (res.headers['set-cookie'] as unknown as string[]).join(';');
      expect(cookie).toContain('tf_session=');
      expect(cookie).toContain('HttpOnly');
      expect(cookie).toContain('SameSite=Lax');
    });

    it('fails with a wrong password (401)', async () => {
      const { res } = await loginAs('admin@trainflow.test', 'wrong-password');
      expect(res.status).toBe(401);
      expect(res.body).toEqual({
        success: false,
        error: { code: 'INVALID_CREDENTIALS', message: 'Invalid email or password' },
      });
    });

    it('fails for an unknown email with the same response', async () => {
      const { res } = await loginAs('ghost@trainflow.test');
      expect(res.status).toBe(401);
      expect(res.body.error.code).toBe('INVALID_CREDENTIALS');
    });

    it('rejects an inactive account (401)', async () => {
      const role = await prisma.role.findUniqueOrThrow({ where: { name: 'OPERATIONS' } });
      await prisma.user.upsert({
        where: { email: 'inactive.e2e@trainflow.test' },
        update: {},
        create: {
          email: 'inactive.e2e@trainflow.test',
          fullName: 'Inactive E2E',
          passwordHash: await argon2.hash(DEMO_PASSWORD),
          isActive: false,
          roleId: role.id,
        },
      });
      const { res } = await loginAs('inactive.e2e@trainflow.test');
      expect(res.status).toBe(401);
    });

    it('returns 400 with details for an invalid body', async () => {
      const res = await request(app.getHttpServer())
        .post('/api/v1/auth/login')
        .send({ email: 'not-an-email' });
      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe('VALIDATION_ERROR');
      expect(res.body.error.details.length).toBeGreaterThan(0);
    });
  });

  describe('protected routes', () => {
    it('blocks unauthenticated access (401)', async () => {
      const res = await request(app.getHttpServer()).get('/api/v1/auth/me');
      expect(res.status).toBe(401);
      expect(res.body.error.code).toBe('UNAUTHENTICATED');
    });

    it('rejects a forged session cookie (401)', async () => {
      const res = await request(app.getHttpServer())
        .get('/api/v1/auth/me')
        .set('Cookie', 'tf_session=forged-token');
      expect(res.status).toBe(401);
    });

    it('returns the current user for a logged-in session', async () => {
      const { agent } = await loginAs('manager@trainflow.test');
      const res = await agent.get('/api/v1/auth/me');
      expect(res.status).toBe(200);
      expect(res.body.data.email).toBe('manager@trainflow.test');
      expect(res.body.data.permissions).toContain('approval:decide');
    });

    it('keeps /health public', async () => {
      const res = await request(app.getHttpServer()).get('/api/v1/health');
      expect(res.status).toBe(200);
      expect(res.body.data.status).toBe('ok');
    });
  });

  describe('RBAC', () => {
    it('trainer cannot view invoices (403)', async () => {
      const { agent } = await loginAs('trainer@trainflow.test');
      const res = await agent.get('/api/v1/probe/invoices');
      expect(res.status).toBe(403);
      expect(res.body.error.code).toBe('FORBIDDEN');
    });

    it('finance can view invoices (200)', async () => {
      const { agent } = await loginAs('finance@trainflow.test');
      expect((await agent.get('/api/v1/probe/invoices')).status).toBe(200);
    });

    it('finance cannot manage users (403)', async () => {
      const { agent } = await loginAs('finance@trainflow.test');
      expect((await agent.get('/api/v1/probe/users')).status).toBe(403);
    });

    it('admin can manage users (200)', async () => {
      const { agent } = await loginAs('admin@trainflow.test');
      expect((await agent.get('/api/v1/probe/users')).status).toBe(200);
    });
  });

  describe('logout', () => {
    it('invalidates the session server-side', async () => {
      const { agent, res } = await loginAs('ops@trainflow.test');
      const stolenCookie = (res.headers['set-cookie'] as unknown as string[])[0].split(';')[0];

      expect((await agent.get('/api/v1/auth/me')).status).toBe(200);
      expect((await agent.post('/api/v1/auth/logout')).status).toBe(200);
      expect((await agent.get('/api/v1/auth/me')).status).toBe(401);

      // Even a copied cookie no longer works: the session row is gone.
      const replay = await request(app.getHttpServer())
        .get('/api/v1/auth/me')
        .set('Cookie', stolenCookie);
      expect(replay.status).toBe(401);
    });
  });
});
