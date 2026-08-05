import { defineConfig } from 'vitest/config';
import { fileURLToPath } from 'node:url';

/**
 * Domain-only test runner.
 *
 * SPEC §12: React components, Telegram handlers and MCP wrappers are deliberately
 * NOT unit-tested — they are thin layers over the tested domain. Coverage
 * thresholds are therefore scoped to `src/domain/**` instead of the whole repo.
 */
export default defineConfig({
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts'],
    coverage: {
      provider: 'v8',
      include: ['src/domain/**/*.ts'],
      exclude: [
        'src/domain/**/*.test.ts',
        'src/domain/**/types.ts',
        // Test scaffolding, not production code.
        'src/domain/fixtures.ts',
      ],
      thresholds: {
        lines: 90,
        functions: 90,
        branches: 85,
        statements: 90,
      },
    },
  },
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
    },
  },
});
