// Builds a Postman collection from the generated OpenAPI file, so the two can never drift apart.
//   pnpm postman      (writes docs/api/trainflow.postman_collection.json)
// Import the result in Postman. Sign in once with "Auth > POST /auth/login"; Postman keeps the session cookie.
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..');
const spec = JSON.parse(readFileSync(resolve(root, 'docs/api/openapi.json'), 'utf8'));
const schemas = spec.components?.schemas ?? {};

const deref = (s) => (s?.$ref ? schemas[s.$ref.split('/').pop()] ?? {} : s ?? {});

/** A small example value for a schema: enough to show the shape, never real data. */
function sample(schema, depth = 0) {
  const s = deref(schema);
  if (depth > 4) return null;
  if (s.enum) return s.enum[0];
  if (s.oneOf || s.anyOf) return sample((s.oneOf ?? s.anyOf)[0], depth + 1);
  if (s.allOf) return Object.assign({}, ...s.allOf.map((x) => sample(x, depth + 1)));
  switch (s.type) {
    case 'object': {
      const out = {};
      const required = new Set(s.required ?? []);
      for (const [k, v] of Object.entries(s.properties ?? {})) if (required.has(k)) out[k] = sample(v, depth + 1);
      return out;
    }
    case 'array': return [];
    case 'integer': case 'number': return s.minimum ?? 1;
    case 'boolean': return false;
    case 'string':
      if (s.format === 'uuid') return '00000000-0000-4000-8000-000000000000';
      if (s.format === 'email') return 'name@example.test';
      if (s.format === 'date') return '2027-01-15';
      if (s.format === 'date-time') return '2027-01-15T09:00:00.000Z';
      return 'string';
    default: return null;
  }
}

const items = new Map(); // folder -> requests
for (const [path, methods] of Object.entries(spec.paths)) {
  for (const [method, op] of Object.entries(methods)) {
    const folder = op.tags?.[0] ?? 'Other';
    const pathVars = [...path.matchAll(/\{(\w+)\}/g)].map((m) => m[1]);
    const query = (op.parameters ?? []).filter((p) => p.in === 'query');
    const url = {
      raw: `{{baseUrl}}${path.replace(/\{(\w+)\}/g, ':$1')}`,
      host: ['{{baseUrl}}'],
      path: path.split('/').filter(Boolean).map((p) => p.replace(/^\{(\w+)\}$/, ':$1')),
      variable: pathVars.map((key) => ({ key, value: '', description: 'Replace with a real id' })),
      query: query.map((p) => ({ key: p.name, value: '', disabled: !p.required, description: p.description })),
    };
    const bodySchema = op.requestBody?.content?.['application/json']?.schema;
    const request = {
      method: method.toUpperCase(),
      header: bodySchema ? [{ key: 'Content-Type', value: 'application/json' }] : [],
      url,
      description: [op.description, op['x-permissions']?.length ? `Permissions: ${op['x-permissions'].join(', ')}` : null].filter(Boolean).join('\n\n'),
      ...(bodySchema ? { body: { mode: 'raw', raw: JSON.stringify(sample(bodySchema), null, 2), options: { raw: { language: 'json' } } } } : {}),
    };
    if (!items.has(folder)) items.set(folder, []);
    items.get(folder).push({ name: `${method.toUpperCase()} ${path.replace('/api/v1', '')}`, request });
  }
}

// Sign-in first, with variables for the credentials, so the rest of the collection works straight away.
const login = items.get('Auth')?.find((i) => i.name === 'POST /auth/login');
if (login) login.request.body.raw = JSON.stringify({ email: '{{email}}', password: '{{password}}' }, null, 2);

const collection = {
  info: {
    name: 'TrainFlow API',
    description: 'Generated from docs/api/openapi.json by scripts/postman.mjs. Run "POST /auth/login" first; Postman keeps the session cookie.',
    schema: 'https://schema.getpostman.com/json/collection/v2.1.0/collection.json',
  },
  variable: [
    { key: 'baseUrl', value: 'http://localhost:4000' },
    { key: 'email', value: 'admin@trainflow.test' },
    { key: 'password', value: '', description: 'Local demo password: see DEMO_PASSWORD in apps/api/prisma/seed.ts' },
  ],
  item: [...items.entries()].sort(([a], [b]) => (a === 'Auth' ? -1 : b === 'Auth' ? 1 : a.localeCompare(b))).map(([name, item]) => ({ name, item })),
};

const out = resolve(root, 'docs/api/trainflow.postman_collection.json');
writeFileSync(out, JSON.stringify(collection, null, 2) + '\n');
console.log(`Wrote ${out} (${[...items.values()].flat().length} requests in ${items.size} folders)`);
