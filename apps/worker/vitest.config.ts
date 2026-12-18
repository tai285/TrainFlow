import { resolve } from 'node:path';
import { config } from 'dotenv';
import { defineConfig } from 'vitest/config';

// Same shared .env as the API: Postgres and Redis from docker compose.
config({ path: resolve(import.meta.dirname, '../../.env'), quiet: true });

export default defineConfig({
  test: { globals: true, include: ['test/**/*.spec.ts'], testTimeout: 20_000, hookTimeout: 20_000 },
});
