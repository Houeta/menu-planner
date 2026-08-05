import { defineConfig, devices } from '@playwright/test';

const PORT = 3100;
const BASE_URL = `http://127.0.0.1:${PORT}`;

/**
 * Smoke coverage only (SPEC §12): add a dish → generate a menu → open the
 * shopping list. Correctness lives in the domain unit tests; these runs exist to
 * prove the layers are wired together.
 *
 * The suite drives a mobile viewport by default because that is the primary
 * design target (SPEC §7).
 */
export default defineConfig({
  testDir: './e2e',
  fullyParallel: false,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  workers: 1,
  reporter: process.env.CI ? [['github'], ['html', { open: 'never' }]] : [['list']],
  use: {
    baseURL: BASE_URL,
    locale: 'uk-UA',
    timezoneId: 'Europe/Kyiv',
    trace: 'on-first-retry',
    screenshot: 'only-on-failure',
  },
  projects: [
    // Mobile first, because that is the primary design target.
    { name: 'mobile', use: { ...devices['Pixel 7'] } },
  ],
  webServer: {
    /**
     * `e2e:prepare` DELETES and rebuilds a dedicated SQLite file, then seeds it.
     *
     * A fresh database per run is what makes this suite deterministic: the flow
     * creates a dish by name, and against a persisted database the second run hits
     * the duplicate-name guard and fails for the wrong reason. The dev database is
     * never touched.
     *
     * Migration runs before the build, because the build must not depend on a
     * database being present.
     */
    command: 'npm run e2e:prepare && npm run build && npm run start',
    url: BASE_URL,
    reuseExistingServer: !process.env.CI,
    timeout: 240_000,
    env: {
      PORT: String(PORT),
      DATABASE_URL: 'file:./data/e2e.db',
      AUTH_MODE: 'dev',
      // Test-only literal so e2e/mcp.spec.ts can authenticate. The real token
      // lives in .env, which is never committed.
      MCP_BEARER_TOKEN: 'e2e-mcp-token',
    },
  },
});
