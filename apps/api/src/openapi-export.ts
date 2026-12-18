// Writes docs/api/openapi.json from the real routes:  pnpm --filter api build && pnpm --filter api openapi:export
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { NestFactory } from '@nestjs/core';
import { config } from 'dotenv';
import { AppModule } from './app.module.js';
import { configureApp } from './app.setup.js';
import { buildOpenApi } from './openapi/openapi.js';

config({ path: resolve(import.meta.dirname, '../../../.env'), quiet: true });

const app = await NestFactory.create(AppModule, { logger: false });
configureApp(app);
await app.init();
const doc = buildOpenApi(app, { title: 'TrainFlow API', version: '1.0.0' });
const out = resolve(import.meta.dirname, '../../../docs/api/openapi.json');
mkdirSync(dirname(out), { recursive: true });
writeFileSync(out, JSON.stringify(doc, null, 2) + '\n');
console.log(`Wrote ${out} (${Object.keys(doc.paths as object).length} paths)`);
await app.close();
