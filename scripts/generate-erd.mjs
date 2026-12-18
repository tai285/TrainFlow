// Writes docs/database/erd.md from apps/api/prisma/schema.prisma, so the diagram cannot drift from the real schema.
//   node scripts/generate-erd.mjs            (or: pnpm erd)
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..');
const schema = readFileSync(resolve(root, 'apps/api/prisma/schema.prisma'), 'utf-8');

const models = [];
const enums = new Map();
for (const m of schema.matchAll(/^model (\w+) \{([\s\S]*?)^\}/gm)) {
  const fields = [];
  let table = m[1];
  for (const raw of m[2].split('\n')) {
    const line = raw.replace(/\/\/.*$/, '').trim();
    if (!line) continue;
    const map = line.match(/^@@map\("(\w+)"\)/);
    if (map) { table = map[1]; continue; }
    if (line.startsWith('@@')) continue;
    const f = line.match(/^(\w+)\s+(\w+)(\[\])?(\?)?\s*(.*)$/);
    if (f) fields.push({ name: f[1], type: f[2], list: !!f[3], optional: !!f[4], attrs: f[5] });
  }
  models.push({ name: m[1], table, fields });
}
for (const e of schema.matchAll(/^enum (\w+) \{([\s\S]*?)^\}/gm)) {
  enums.set(e[1], e[2].split('\n').map((l) => l.replace(/\/\/.*$/, '').trim()).filter(Boolean));
}
const names = new Set(models.map((m) => m.name));

const edges = [];
for (const m of models) {
  for (const f of m.fields) {
    const rel = f.attrs.match(/@relation\((?:"[^"]*",\s*)?fields:\s*\[(\w+)\]/);
    if (rel && names.has(f.type)) {
      const fk = m.fields.find((x) => x.name === rel[1]);
      edges.push({ parent: f.type, child: m.name, label: rel[1], optional: !!fk?.optional, unique: /@unique/.test(fk?.attrs ?? '') });
    }
  }
}

const scalar = (f) => !names.has(f.type);
const typeName = (f) => (enums.has(f.type) ? `enum_${f.type}` : f.type);
const out = [];
out.push('# Database ERD', '', 'Generated from `apps/api/prisma/schema.prisma` by `node scripts/generate-erd.mjs`. Do not edit by hand.', '',
  `${models.length} tables, ${enums.size} enums. Conventions: UUID primary keys; human-readable references (COM-000001) are separate columns; money is integer sen; timestamps are UTC (timestamptz); foreign keys everywhere; history is archived or status-flagged, never silently deleted.`, '');
out.push('```mermaid', 'erDiagram');
for (const e of edges) {
  const right = e.unique ? (e.optional ? '|o' : '||') : e.optional ? 'o{' : '|{';
  out.push(`  ${e.parent} ||--${right} ${e.child} : "${e.label}"`);
}
for (const m of models) {
  out.push(`  ${m.name} {`);
  for (const f of m.fields.filter(scalar)) {
    const keys = [/@id/.test(f.attrs) ? 'PK' : '', models.some((x) => x.fields.some((y) => y.attrs.includes(`fields: [${f.name}]`) && x.name === m.name)) ? 'FK' : '', /@unique/.test(f.attrs) && !/@id/.test(f.attrs) ? 'UK' : ''].filter(Boolean).join(',');
    out.push(`    ${typeName(f)}${f.list ? '_array' : ''} ${f.name}${keys ? ` ${keys}` : ''}`);
  }
  out.push('  }');
}
out.push('```', '', '## Tables', '', '| Model | Table | Columns |', '|---|---|---|');
for (const m of models) out.push(`| ${m.name} | \`${m.table}\` | ${m.fields.filter(scalar).length} |`);
out.push('', '## Enums', '');
for (const [n, vals] of enums) out.push(`- **${n}**: ${vals.join(', ')}`);
out.push('');
writeFileSync(resolve(root, 'docs/database/erd.md'), out.join('\n'));
console.log(`Wrote docs/database/erd.md (${models.length} tables, ${edges.length} relations, ${enums.size} enums)`);
