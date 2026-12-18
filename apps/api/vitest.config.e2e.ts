import { defineConfig } from 'vitest/config';

export default defineConfig({
  resolve: { tsconfigPaths: true },
  test: {
    globals: true,
    root: './',
    include: ['**/*.e2e-spec.ts'],
    // Sign-in hashes with Argon2id on purpose; with a dozen test files running at once it can pass 5 s on a busy machine.
    testTimeout: 20_000,
    hookTimeout: 30_000,
  },
});
