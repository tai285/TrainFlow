// A small load test for the busiest read endpoints.
//   node scripts/loadtest.mjs [baseUrl] [seconds] [connections]
// Defaults: http://localhost:4001 (the container stack), 8 seconds per endpoint, 20 connections.
// It signs in once as the demo admin and reuses that session. Reads only: it creates and changes nothing.
// The demo password is read from TRAINFLOW_PASSWORD (see DEMO_PASSWORD in apps/api/prisma/seed.ts).
import autocannon from 'autocannon';

const base = (process.argv[2] ?? 'http://localhost:4001').replace(/\/+$/, '');
const seconds = Number(process.argv[3] ?? 8);
const connections = Number(process.argv[4] ?? 20);
const password = process.env.TRAINFLOW_PASSWORD;
if (!password) {
  console.error('Set TRAINFLOW_PASSWORD to the local demo password (DEMO_PASSWORD in apps/api/prisma/seed.ts).');
  process.exit(2);
}

const res = await fetch(`${base}/api/v1/auth/login`, {
  method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email: 'admin@trainflow.test', password }),
});
if (!res.ok) { console.error(`Login failed (${res.status})`); process.exit(1); }
const cookie = res.headers.getSetCookie()[0].split(';')[0];

const targets = [
  ['health (no database work)', '/api/v1/health'],
  ['companies list', '/api/v1/companies?pageSize=20'],
  ['companies search', '/api/v1/companies?search=sdn&pageSize=20'],
  ['participants search', '/api/v1/participants?search=tan&pageSize=20'],
  ['sessions list', '/api/v1/sessions?pageSize=20'],
  ['dashboard', '/api/v1/dashboard'],
  ['operations report', '/api/v1/reports/operations'],
  ['unread notifications', '/api/v1/notifications/unread-count'],
  ['activity feed (MongoDB)', '/api/v1/activity?limit=20'],
];

const rows = [];
for (const [name, path] of targets) {
  const r = await autocannon({ url: base + path, connections, duration: seconds, headers: { cookie }, timeout: 10 });
  rows.push({
    endpoint: name,
    'req/s': Math.round(r.requests.average),
    'p50 ms': r.latency.p50,
    'p97.5 ms': r.latency.p97_5,
    'p99 ms': r.latency.p99,
    'max ms': r.latency.max,
    errors: r.errors + r.timeouts + r.non2xx,
  });
  console.error(`done: ${name}`);
}
console.table(rows);
console.log(`\n| Endpoint | req/s | p50 ms | p97.5 ms | p99 ms | max ms | errors |\n|---|---:|---:|---:|---:|---:|---:|`);
for (const r of rows) console.log(`| ${r.endpoint} | ${r['req/s']} | ${r['p50 ms']} | ${r['p97.5 ms']} | ${r['p99 ms']} | ${r['max ms']} | ${r.errors} |`);
if (rows.some((r) => r.errors > 0)) process.exitCode = 1;
