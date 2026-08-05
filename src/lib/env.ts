import { z } from 'zod';

/**
 * Environment validation at the process boundary.
 *
 * Parsing is lazy and cached: a missing Telegram token must not stop the web UI
 * from starting, so feature-specific secrets are declared optional here and
 * asserted at their point of use via `requireSecret`.
 */

const DEFAULT_DATABASE_URL = 'file:./data/menu-planner.db';

export const AUTH_MODES = ['proxy', 'passphrase', 'dev'] as const;
export const CRON_MODES = ['in-process', 'external'] as const;

const envSchema = z.object({
  DATABASE_URL: z.string().min(1).default(DEFAULT_DATABASE_URL),

  APP_BASE_URL: z.url().default('http://localhost:3000'),
  APP_TIMEZONE: z.string().min(1).default('Europe/Kyiv'),

  AUTH_MODE: z.enum(AUTH_MODES).default('dev'),
  AUTH_PROXY_HEADER: z.string().min(1).default('X-Forwarded-User'),
  AUTH_PASSPHRASE: z.string().optional(),
  AUTH_SESSION_SECRET: z.string().optional(),
  DEV_USER: z.string().optional(),

  MCP_BEARER_TOKEN: z.string().optional(),

  TELEGRAM_BOT_TOKEN: z.string().optional(),
  TELEGRAM_WEBHOOK_SECRET: z.string().optional(),
  REQUIRED_APPROVALS: z.coerce.number().int().min(1).max(2).default(2),

  CRON_MODE: z.enum(CRON_MODES).default('in-process'),
  CRON_BEARER_TOKEN: z.string().optional(),
  CRON_WEEKLY_PLAN: z.string().min(1).default('0 18 * * 0'),
  CRON_PREP_AHEAD: z.string().min(1).default('0 21 * * *'),
});

export type Env = z.infer<typeof envSchema>;

let cached: Env | null = null;

/** Blank strings in compose files mean "unset", not "empty value". */
function withoutBlanks(source: NodeJS.ProcessEnv): Record<string, string> {
  const result: Record<string, string> = {};
  for (const [key, value] of Object.entries(source)) {
    if (typeof value === 'string' && value.trim() !== '') result[key] = value;
  }
  return result;
}

export function getEnv(): Env {
  if (cached !== null) return cached;

  const parsed = envSchema.safeParse(withoutBlanks(process.env));
  if (!parsed.success) {
    const details = parsed.error.issues
      .map((issue) => `  ${issue.path.join('.') || '(root)'}: ${issue.message}`)
      .join('\n');
    throw new Error(`Invalid environment configuration:\n${details}`);
  }

  cached = parsed.data;
  return cached;
}

/** Test seam: forces the next `getEnv()` to re-read `process.env`. */
export function resetEnvCache(): void {
  cached = null;
}

type OptionalSecretKey = {
  [K in keyof Env]-?: undefined extends Env[K] ? K : never;
}[keyof Env];

/**
 * Reads a secret that is only required by one feature, failing with a message
 * that names the variable instead of a generic 401 further down the stack.
 */
export function requireSecret(key: OptionalSecretKey, feature: string): string {
  const value = getEnv()[key];
  if (typeof value !== 'string' || value.length === 0) {
    throw new Error(`${key} must be set to use ${feature}. See .env.example.`);
  }
  return value;
}
