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

/**
 * How Telegram updates reach the app.
 *
 * `polling` — the bot asks Telegram for updates. Works behind NAT with no public
 * address and no secret, which is what a home deployment on a LAN actually is.
 * `webhook` — Telegram posts to `APP_BASE_URL/api/telegram/webhook`. Needs a public
 * HTTPS address, a registered webhook (`npm run bot:webhook`) and
 * `TELEGRAM_WEBHOOK_SECRET`.
 */
export const TELEGRAM_MODES = ['polling', 'webhook'] as const;

/** 'HH:MM', 24-hour. */
const WALL_CLOCK_PATTERN = /^([01]\d|2[0-3]):([0-5]\d)$/;

/** `openssl rand -hex 32` gives 64 characters; anything shorter is a placeholder. */
export const MIN_SESSION_SECRET_LENGTH = 16;

const envSchema = z.object({
  DATABASE_URL: z.string().min(1).default(DEFAULT_DATABASE_URL),

  /**
   * Where uploaded dish photos are written.
   *
   * Defaults next to the development database. In Docker this points at the same
   * volume the database lives in, so photos survive a redeploy and the household's
   * data stays one directory to back up.
   */
  UPLOADS_DIR: z.string().min(1).default('./data/uploads'),

  APP_BASE_URL: z.url().default('http://localhost:3000'),
  APP_TIMEZONE: z.string().min(1).default('Europe/Kyiv'),

  AUTH_MODE: z.enum(AUTH_MODES).default('dev'),
  AUTH_PROXY_HEADER: z.string().min(1).default('X-Forwarded-User'),
  AUTH_PASSPHRASE: z.string().optional(),
  AUTH_SESSION_SECRET: z.string().optional(),
  DEV_USER: z.string().optional(),

  MCP_BEARER_TOKEN: z.string().optional(),

  TELEGRAM_BOT_TOKEN: z.string().optional(),
  /*
   * Defaults to polling, because that is the mode that works where this app runs.
   * A webhook needs a public HTTPS address; a home deployment on a LAN has none, and
   * the previous webhook-only setup meant `/start` could never arrive at all.
   */
  TELEGRAM_MODE: z.enum(TELEGRAM_MODES).default('polling'),
  TELEGRAM_WEBHOOK_SECRET: z.string().optional(),
  REQUIRED_APPROVALS: z.coerce.number().int().min(1).max(2).default(2),

  CRON_MODE: z.enum(CRON_MODES).default('in-process'),
  CRON_BEARER_TOKEN: z.string().optional(),

  /*
   * Times of day, not cron expressions.
   *
   * Every scheduling decision is made by one `runTick`, which both the in-process
   * task and POST /api/cron/tick call — that is what stops the two trigger paths
   * from drifting apart. The tick cannot evaluate a cron expression without
   * reimplementing a parser, so the schedule is plain times and the in-process task
   * simply fires every minute.
   */
  SCHEDULE_WEEKLY_PLAN_AT: z
    .string()
    .regex(WALL_CLOCK_PATTERN, 'Час має бути у форматі ГГ:ХХ')
    .default('18:00'),
  /** ISO weekday: Monday 1 … Sunday 7. */
  SCHEDULE_WEEKLY_PLAN_WEEKDAY: z.coerce.number().int().min(1).max(7).default(7),
  SCHEDULE_PREP_AHEAD_AT: z
    .string()
    .regex(WALL_CLOCK_PATTERN, 'Час має бути у форматі ГГ:ХХ')
    .default('21:00'),
})
  /*
   * Passphrase mode needs both of its secrets, and needs them at BOOT.
   *
   * Failing here rather than at the first request is the whole point: a container
   * published on a domain with `AUTH_MODE=passphrase` and an empty passphrase would
   * otherwise start happily and serve a login form that can never be satisfied —
   * or, worse, a future refactor could read the blank as "no passphrase required".
   */
  .superRefine((env, ctx) => {
    if (env.AUTH_MODE !== 'passphrase') return;

    if (env.AUTH_PASSPHRASE === undefined || env.AUTH_PASSPHRASE.length === 0) {
      ctx.addIssue({
        code: 'custom',
        path: ['AUTH_PASSPHRASE'],
        message: 'must be set when AUTH_MODE=passphrase',
      });
    }

    if (
      env.AUTH_SESSION_SECRET === undefined ||
      env.AUTH_SESSION_SECRET.length < MIN_SESSION_SECRET_LENGTH
    ) {
      ctx.addIssue({
        code: 'custom',
        path: ['AUTH_SESSION_SECRET'],
        message:
          `must be at least ${MIN_SESSION_SECRET_LENGTH} characters when ` +
          'AUTH_MODE=passphrase (openssl rand -hex 32)',
      });
    }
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
