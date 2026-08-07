'use server';

import { cookies, headers } from 'next/headers';
import { redirect } from 'next/navigation';

import {
  LOGIN_PATH,
  configuredPassphrase,
  isSessionAuthEnabled,
  sessionSecret,
} from '@/lib/auth';
import {
  SESSION_COOKIE,
  SESSION_MAX_AGE_SECONDS,
  createSessionToken,
  passphraseMatches,
} from '@/lib/session';
import { getUserById } from '@/services/users';

/**
 * Sign in and sign out (SPEC §10).
 *
 * The passphrase is shared; the identity is not. Both halves are required, because
 * the whole reason this mode exists is that a rating has to be attributable to one
 * of two people.
 */

/**
 * Only the TYPE is exported alongside the actions.
 *
 * A `'use server'` module may export nothing but async functions — a plain
 * `const NO_LOGIN_ERROR = { error: null }` here makes the whole route fail to load
 * with "can only export async functions, found object". Types are erased, so they
 * are the one exception.
 */
export type LoginState = {
  readonly error: string | null;
  /**
   * Who was chosen on the attempt that failed.
   *
   * React resets the form once an action settles, which put the identity radio
   * back on the first user while the pill still looked selected — so retrying after
   * a mistyped password quietly signed the WRONG person in. Echoing the choice back
   * lets the form restore it.
   */
  readonly userId: number | null;
};

/**
 * Throttling for a form that is reachable from the internet.
 *
 * A memorable passphrase behind an unthrottled form is a few hours of guessing. The
 * app is single-process by design (SPEC §14), so an in-memory counter is both
 * sufficient and honest — there is no second instance for it to disagree with.
 * Counting failures globally rather than per-IP is intentional: there are two
 * legitimate users, so a shared bucket costs them a short wait, while per-IP buckets
 * are trivially defeated.
 */
const FREE_ATTEMPTS = 4;
const DELAY_STEP_MS = 400;
const MAX_DELAY_MS = 5_000;
/** Failures stop counting once nobody has tried for this long. */
const DECAY_MS = 10 * 60_000;

let failedAttempts = 0;
let lastFailureAt = 0;

/**
 * A delay, not a lockout.
 *
 * Refusing outright after N failures reads as the safer design and is not: the counter
 * is global, so anyone on the internet could hold both members of the household out of
 * their own menu indefinitely for the cost of eight requests a minute. Slowing every
 * answer down instead costs an attacker their entire throughput — a correct passphrase
 * is still always accepted — while the two legitimate people wait a few seconds at
 * worst, on the rare occasion they mistype.
 */
function currentDelayMs(now: number): number {
  if (now - lastFailureAt > DECAY_MS) failedAttempts = 0;
  const over = Math.max(0, failedAttempts - FREE_ATTEMPTS);
  return Math.min(over * DELAY_STEP_MS, MAX_DELAY_MS);
}

function registerFailure(now: number): void {
  failedAttempts += 1;
  lastFailureAt = now;
}

function pause(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Only the app's own paths, so `?next=` cannot become an open redirect.
 *
 * Rejecting `//host` is not enough: browsers treat a backslash as a separator in the
 * authority position, so `/\evil.example` is sent as a protocol-relative URL to
 * another origin — a link that survives a real, successful login and lands the person
 * somewhere else entirely. Anything with a backslash, and anything that parses as
 * having its own origin, is refused.
 */
function safeRedirectTarget(raw: FormDataEntryValue | null): string {
  const value = typeof raw === 'string' ? raw : '';

  if (!value.startsWith('/')) return '/';
  if (value.startsWith('//') || value.includes('\\')) return '/';

  // A relative URL resolved against any base must stay on that base.
  try {
    const probe = new URL(value, 'https://menu-planner.invalid');
    if (probe.origin !== 'https://menu-planner.invalid') return '/';
  } catch {
    return '/';
  }

  return value;
}

/**
 * Whether this request reached us over HTTPS.
 *
 * Deriving it from `APP_BASE_URL` was wrong: docker-compose defaults that variable to
 * `http://localhost:3000` and nothing else needs it under the default polling mode, so
 * a container published behind a TLS proxy would issue its 90-day session cookie
 * WITHOUT `Secure` — the one deployment shape this whole auth mode exists for. The
 * forwarded header describes the actual connection, and `APP_BASE_URL` remains as a
 * fallback for a proxy that does not set it.
 */
async function isHttpsRequest(): Promise<boolean> {
  const forwarded = (await headers()).get('x-forwarded-proto');
  if (forwarded !== null && forwarded.length > 0) {
    // A proxy chain sends a comma-separated list; the client-most entry is first.
    return forwarded.split(',')[0]?.trim().toLowerCase() === 'https';
  }
  return (process.env.APP_BASE_URL ?? '').startsWith('https://');
}

export async function signInAction(
  _previous: LoginState,
  formData: FormData,
): Promise<LoginState> {
  if (!isSessionAuthEnabled()) redirect('/');

  const rawUserId = Number(formData.get('userId'));
  const userId = Number.isInteger(rawUserId) && rawUserId > 0 ? rawUserId : null;

  if (userId === null) {
    return { error: 'Виберіть, хто заходить.', userId: null };
  }

  // Slow every answer down in proportion to recent failures, then answer honestly.
  const now = Date.now();
  await pause(currentDelayMs(now));

  const passphrase = String(formData.get('passphrase') ?? '');
  const user = await getUserById(userId);

  // One message for both failures: which half was wrong is not a visitor's business.
  if (user === null || !passphraseMatches(configuredPassphrase(), passphrase)) {
    registerFailure(now);
    return { error: 'Невірний пароль.', userId };
  }

  failedAttempts = 0;

  const store = await cookies();
  store.set(SESSION_COOKIE, await createSessionToken(sessionSecret(), user.id), {
    httpOnly: true,
    sameSite: 'lax',
    path: '/',
    maxAge: SESSION_MAX_AGE_SECONDS,
    /*
     * `secure` only behind HTTPS. A home deployment is often reached over plain http
     * on a LAN name, and a Secure cookie is silently dropped there — which would
     * present as "login does nothing", with no error anywhere to explain it. So the
     * flag follows the ACTUAL connection rather than a configuration value that may
     * never have been set.
     */
    secure: await isHttpsRequest(),
  });

  redirect(safeRedirectTarget(formData.get('next')));
}

export async function signOutAction(): Promise<void> {
  const store = await cookies();
  store.delete(SESSION_COOKIE);
  redirect(LOGIN_PATH);
}
