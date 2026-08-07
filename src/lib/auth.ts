import { cookies, headers } from 'next/headers';

import type { User } from '@/domain/types';
import { findUserByName, getUserById, listUsers } from '@/services/users';
import { getEnv } from './env';
import { SESSION_COOKIE, readSessionToken } from './session';

/**
 * Who is using the app (SPEC §10).
 *
 * Identity comes from whatever sits in front of the app:
 *
 * - `proxy` — trust an identity header set by oauth2-proxy, Authelia or similar.
 *   Safe ONLY because the app is not reachable except through that proxy; the
 *   header is trivially forgeable otherwise.
 * - `passphrase` — one shared passphrase plus a "who is this" choice, held in a
 *   signed cookie. This is the mode for a container published on a domain with no
 *   proxy in front of it.
 * - `dev` — local development, no auth at all.
 *
 * Passphrase mode is deliberately not a user-account system: SPEC §10 rules
 * registration out and there are exactly two people. What it *must* get right is
 * WHICH of the two is acting, because ratings and menu approvals are attributed to
 * them — a shared identity is what made rating on someone else's behalf impossible.
 */

export const LOGIN_PATH = '/login';

/** `openssl rand -hex 32` produces 64; refuse anything that looks like a placeholder. */
const MIN_SECRET_LENGTH = 16;

/** Whether a request must carry a session before it may reach the app. */
export function isSessionAuthEnabled(): boolean {
  return getEnv().AUTH_MODE === 'passphrase';
}

/**
 * The signing secret, refusing to start rather than defaulting.
 *
 * A generated-on-boot fallback would silently log everyone out on every restart,
 * and a hardcoded one would make every deployment forgeable. Neither is acceptable
 * for a mode whose whole point is that the app is publicly reachable.
 */
export function sessionSecret(): string {
  const secret = getEnv().AUTH_SESSION_SECRET;
  if (secret === undefined || secret.length < MIN_SECRET_LENGTH) {
    throw new Error(
      `AUTH_SESSION_SECRET must be set (at least ${MIN_SECRET_LENGTH} characters) ` +
        'when AUTH_MODE=passphrase. Generate one with: openssl rand -hex 32',
    );
  }
  return secret;
}

export function configuredPassphrase(): string {
  const passphrase = getEnv().AUTH_PASSPHRASE;
  if (passphrase === undefined || passphrase.length === 0) {
    throw new Error(
      'AUTH_PASSPHRASE must be set when AUTH_MODE=passphrase. See .env.example.',
    );
  }
  return passphrase;
}

async function userFromSession(): Promise<User | null> {
  const store = await cookies();
  const payload = await readSessionToken(
    sessionSecret(),
    store.get(SESSION_COOKIE)?.value,
  );
  if (payload === null) return null;

  return getUserById(payload.uid);
}

export async function getCurrentUser(): Promise<User | null> {
  const env = getEnv();

  if (env.AUTH_MODE === 'proxy') {
    const requestHeaders = await headers();
    const name = requestHeaders.get(env.AUTH_PROXY_HEADER);
    if (name === null || name.trim().length === 0) return null;
    return findUserByName(name);
  }

  if (env.AUTH_MODE === 'passphrase') {
    return userFromSession();
  }

  if (env.DEV_USER !== undefined) return findUserByName(env.DEV_USER);
  // Convenience for a freshly seeded database with no DEV_USER set.
  const [first] = await listUsers();
  return first ?? null;
}

/**
 * The current user, or the first seeded one — for pages that must render something.
 *
 * The fallback is deliberately NOT applied in `passphrase` mode. Falling back there
 * would attribute a rating or an approval to whoever happens to be first in the
 * table, which is precisely the bug this mode exists to fix; an unauthenticated
 * request cannot reach such a page anyway, because the middleware redirects it.
 */
export async function getCurrentUserOrFirst(): Promise<User | null> {
  const current = await getCurrentUser();
  if (current !== null) return current;
  if (isSessionAuthEnabled()) return null;

  const [first] = await listUsers();
  return first ?? null;
}
