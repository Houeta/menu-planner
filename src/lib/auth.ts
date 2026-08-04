import { headers } from 'next/headers';

import type { User } from '@/domain/types';
import { findUserByName, listUsers } from '@/services/users';
import { getEnv } from './env';

/**
 * Who is using the app (SPEC §10).
 *
 * This is deliberately not an authentication system. The app serves two people on
 * a home network and is never publicly reachable, so identity comes from whatever
 * sits in front of it:
 *
 * - `proxy` — trust an identity header set by oauth2-proxy, Authelia or similar.
 *   Safe ONLY because the app is not reachable except through that proxy; the
 *   header is trivially forgeable otherwise.
 * - `dev` — local development, no auth at all.
 * - `passphrase` — not implemented yet; see below.
 */

export async function getCurrentUser(): Promise<User | null> {
  const env = getEnv();

  if (env.AUTH_MODE === 'proxy') {
    const requestHeaders = await headers();
    const name = requestHeaders.get(env.AUTH_PROXY_HEADER);
    if (name === null || name.trim().length === 0) return null;
    return findUserByName(name);
  }

  if (env.AUTH_MODE === 'dev') {
    if (env.DEV_USER !== undefined) return findUserByName(env.DEV_USER);
    // Convenience for a freshly seeded database with no DEV_USER set.
    const [first] = await listUsers();
    return first ?? null;
  }

  /**
   * Passphrase mode lands in M5, together with the Telegram binding that needs
   * the same identity.
   *
   * It throws rather than falling back to "the first user", because silently
   * authenticating as somebody is worse than not starting: ratings and menu
   * approvals would be attributed to the wrong person with no indication.
   */
  throw new Error(
    'AUTH_MODE=passphrase is not implemented yet (planned for M5). ' +
      'Use AUTH_MODE=proxy behind a reverse proxy, or AUTH_MODE=dev locally.',
  );
}

/** The current user, or the first seeded one — for pages that must render something. */
export async function getCurrentUserOrFirst(): Promise<User | null> {
  const current = await getCurrentUser();
  if (current !== null) return current;

  const [first] = await listUsers();
  return first ?? null;
}
