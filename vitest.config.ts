import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['packages/*/test/**/*.test.ts', 'scripts/test/**/*.test.ts'],
    testTimeout: 30_000,
    pool: 'forks',
    coverage: {
      provider: 'v8',
      include: ['packages/*/src/**/*.ts'],
      exclude: ['packages/test-harness/**', 'packages/*/src/**/index.ts'],
      reporter: ['text-summary', 'json-summary', 'html'],
      reportsDirectory: 'coverage',
      // Release gate (spec): >=85% lines and >=80% branches on core, adapters and rule engine.
      thresholds: {
        'packages/core/src/**': { lines: 85, branches: 80 },
        'packages/adapters/src/**': { lines: 85, branches: 80 },
        'packages/engine/src/**': { lines: 85, branches: 80 },
      },
    },
  },
});
