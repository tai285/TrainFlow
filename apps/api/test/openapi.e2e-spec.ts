import type { INestApplication } from '@nestjs/common';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { PERMISSIONS } from '../src/auth/permissions.js';
import { createTestApp, loginAs } from './helpers.js';

type Op = { 'x-permissions': string[]; security?: unknown[]; parameters?: { name: string; in: string; required: boolean; schema: Record<string, unknown> }[]; requestBody?: { content: { 'application/json': { schema: { properties?: Record<string, { enum?: string[] }>; required?: string[] } } } }; responses: Record<string, unknown> };
type Doc = { openapi: string; paths: Record<string, Record<string, Op>>; components: { schemas: Record<string, unknown> } };

describe('OpenAPI document (e2e)', () => {
  let app: INestApplication<App>;
  let doc: Doc;
  beforeAll(async () => {
    app = await createTestApp();
    const admin = await loginAs(app, 'admin');
    const res = await admin.get('/api/v1/openapi.json');
    expect(res.status).toBe(200);
    doc = res.body.data as Doc;
  });
  afterAll(() => app.close());

  const ops = () => Object.entries(doc.paths).flatMap(([path, verbs]) => Object.entries(verbs).map(([verb, op]) => ({ key: `${verb.toUpperCase()} ${path}`, path, verb, op })));

  it('is only available to signed-in users', async () => {
    expect((await request(app.getHttpServer()).get('/api/v1/openapi.json')).status).toBe(401);
  });

  it('describes the whole API', () => {
    expect(doc.openapi).toBe('3.1.0');
    expect(ops().length).toBeGreaterThan(90);
    expect(Object.keys(doc.paths).length).toBeGreaterThan(60);
    expect(() => JSON.stringify(doc)).not.toThrow();
  });

  it('SECURITY: exactly these operations are public, everything else needs the session cookie', () => {
    const open = ops().filter((o) => !o.op.security).map((o) => o.key).sort();
    expect(open).toEqual(['GET /api/v1/health', 'GET /api/v1/verify/{code}', 'POST /api/v1/auth/login']);
    for (const o of ops().filter((x) => x.op.security)) expect(o.op.security).toEqual([{ cookieAuth: [] }]);
  });

  it('every permission named in the document is a real permission', () => {
    for (const o of ops()) for (const p of o.op['x-permissions']) expect(PERMISSIONS as readonly string[]).toContain(p);
  });

  it('shows who may do what (spot checks against the code)', () => {
    expect(doc.paths['/api/v1/invoices'].get['x-permissions']).toEqual(['invoice:read']);
    expect(doc.paths['/api/v1/invoices'].post['x-permissions']).toEqual(['invoice:write']);
    expect(doc.paths['/api/v1/users'].post['x-permissions']).toEqual(['user:manage']);
    expect(doc.paths['/api/v1/training-requests/{id}/create-session'].post['x-permissions']).toEqual(['request:write', 'session:write']);
    expect(doc.paths['/api/v1/auth/me'].get['x-permissions']).toEqual([]);
  });

  it('documents request bodies from the real validation schemas', () => {
    const body = doc.paths['/api/v1/users'].post.requestBody!.content['application/json'].schema;
    expect(body.required).toEqual(expect.arrayContaining(['email', 'fullName', 'role']));
    expect(body.properties!.role.enum).toEqual(expect.arrayContaining(['SUPER_ADMIN', 'OPERATIONS', 'TRAINER']));
  });

  it('documents query and path parameters', () => {
    const list = doc.paths['/api/v1/invoices'].get.parameters!;
    expect(list.map((p) => p.name)).toEqual(expect.arrayContaining(['page', 'pageSize', 'status', 'overdue']));
    expect(list.find((p) => p.name === 'status')!.schema.enum).toContain('PARTIALLY_PAID');
    const one = doc.paths['/api/v1/invoices/{id}'].get.parameters!;
    expect(one).toEqual([expect.objectContaining({ name: 'id', in: 'path', required: true })]);
  });

  it('every path parameter in a URL is declared, and every $ref resolves', () => {
    for (const o of ops()) {
      for (const m of o.path.matchAll(/\{(\w+)\}/g)) expect((o.op.parameters ?? []).some((p) => p.name === m[1] && p.in === 'path'), `${o.key} {${m[1]}}`).toBe(true);
    }
    const refs = [...JSON.stringify(doc).matchAll(/"\$ref":"#\/components\/(schemas|responses)\/(\w+)"/g)].map((m) => [m[1], m[2]] as const);
    expect(refs.length).toBeGreaterThan(100);
    for (const [kind, name] of refs) expect((doc.components as unknown as Record<string, Record<string, unknown>>)[kind], `${kind}/${name}`).toHaveProperty(name);
  });

  it('marks file downloads and rate-limited routes', () => {
    expect(JSON.stringify(doc.paths['/api/v1/reports/invoices.csv'].get.responses)).toContain('text/csv');
    expect(doc.paths['/api/v1/auth/login'].post.responses).toHaveProperty('429');
    expect(doc.paths['/api/v1/verify/{code}'].get.responses).toHaveProperty('429');
  });

  it('the committed docs/api/openapi.json matches the code (regenerate with: pnpm --filter api build && pnpm --filter api openapi:export)', () => {
    const file = JSON.parse(readFileSync(resolve(import.meta.dirname, '../../../docs/api/openapi.json'), 'utf-8')) as unknown;
    expect(file).toEqual(JSON.parse(JSON.stringify(doc)));
  });
});
