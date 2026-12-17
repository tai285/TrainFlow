import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { createTestApp, DEMO_PASSWORD } from './helpers.js';

const RUN = (Date.now().toString(36) + Math.random().toString(36).slice(2, 6)).toLowerCase();

describe('Rate limits and security headers (e2e)', () => {
  let app: INestApplication<App>;
  // A fresh app has fresh in-memory counters, so these tests never affect other test files.
  beforeAll(async () => { app = await createTestApp(); });
  afterAll(() => app.close());

  const login = (email: string, password: string, ip: string) =>
    request(app.getHttpServer()).post('/api/v1/auth/login').set('X-Forwarded-For', ip).send({ email, password });

  it('locks a client out after 5 failed sign-ins, with Retry-After, whatever the email', async () => {
    const email = `nobody-${RUN}@example.test`; // does not exist: must behave exactly like a wrong password
    for (let i = 0; i < 5; i++) expect((await login(email, 'wrong-password-1', '10.1.0.1')).status).toBe(401);
    const blocked = await login(email, 'wrong-password-1', '10.1.0.1');
    expect(blocked.status).toBe(429);
    expect(blocked.body.error.code).toBe('RATE_LIMITED');
    expect(Number(blocked.headers['retry-after'])).toBeGreaterThan(0);
    expect(blocked.body.error.retryAfter).toBeUndefined(); // the header carries it; the body stays clean
  });

  it('one attacker address cannot lock the real owner out from elsewhere', async () => {
    for (let i = 0; i < 5; i++) await login('ops@trainflow.test', 'wrong-password-1', '10.2.0.1');
    expect((await login('ops@trainflow.test', DEMO_PASSWORD, '10.2.0.1')).status).toBe(429); // even the right password, from the attacking address
    expect((await login('ops@trainflow.test', DEMO_PASSWORD, '10.2.0.2')).status).toBe(200); // the owner on another address is fine
  });

  it('a successful sign-in clears the address counter', async () => {
    for (let i = 0; i < 4; i++) await login('finance@trainflow.test', 'wrong-password-1', '10.3.0.1');
    expect((await login('finance@trainflow.test', DEMO_PASSWORD, '10.3.0.1')).status).toBe(200);
    for (let i = 0; i < 4; i++) expect((await login('finance@trainflow.test', 'wrong-password-1', '10.3.0.1')).status).toBe(401);
  });

  it('successful sign-ins never count against anyone', async () => {
    for (let i = 0; i < 8; i++) expect((await login('manager@trainflow.test', DEMO_PASSWORD, '10.4.0.1')).status).toBe(200);
  });

  it('caps one account across many addresses (20 failures), without needing any single address to be noisy', async () => {
    const email = `spread-${RUN}@example.test`;
    for (let i = 0; i < 20; i++) expect((await login(email, 'wrong-password-1', `10.5.${Math.floor(i / 200)}.${i + 1}`)).status).toBe(401);
    expect((await login(email, 'wrong-password-1', '10.5.9.9')).status).toBe(429);
  });

  it('rate limits the public certificate check per address (60 per minute)', async () => {
    const ask = (ip: string) => request(app.getHttpServer()).get('/api/v1/verify/AAAAAAAAAAAA').set('X-Forwarded-For', ip);
    for (let i = 0; i < 60; i++) expect((await ask('10.6.0.1')).status).toBe(404);
    const blocked = await ask('10.6.0.1');
    expect(blocked.status).toBe(429);
    expect(blocked.headers['retry-after']).toBeDefined();
    expect((await ask('10.6.0.2')).status).toBe(404); // someone else is unaffected
  });

  it('sends security headers, hides the framework and forbids caching', async () => {
    const r = await request(app.getHttpServer()).get('/api/v1/health');
    expect(r.headers['x-content-type-options']).toBe('nosniff');
    expect(r.headers['x-frame-options']).toBe('DENY');
    expect(r.headers['referrer-policy']).toBe('no-referrer');
    expect(r.headers['cache-control']).toBe('no-store');
    expect(r.headers['content-security-policy']).toContain("frame-ancestors 'none'");
    expect(r.headers['x-powered-by']).toBeUndefined();
  });
});
