import { NextResponse, type NextRequest } from 'next/server';

import { SESSION_COOKIE, readSessionToken } from '@/lib/session';

/**
 * The gate in front of every page (SPEC §10).
 *
 * This runs before any Server Component, which is the only place a redirect can be
 * decided once for the whole app rather than remembered on each new page. Forgetting
 * it on one route is how a household app published on a domain leaks its contents.
 *
 * Named `proxy`, not `middleware`: Next.js 16 deprecated the `middleware` file
 * convention and renamed it, warning on every dev boot. Same signature, same runtime.
 *
 * `AUTH_SESSION_SECRET` is read from `process.env` directly rather than through
 * `getEnv()`: this runs on the Edge runtime, and `lib/env.ts` would pull Zod and the
 * whole configuration schema in for one string. The check here is deliberately the
 * simplest possible — is there a validly signed, unexpired cookie — with the actual
 * user lookup left to `lib/auth.ts` on the server.
 *
 * `src/lib/session.ts` uses Web Crypto for exactly this reason: the token minted by
 * the login action and the token verified here come from one implementation.
 */

const LOGIN_PATH = '/login';

/**
 * Paths that authenticate themselves and must never be redirected to a login page.
 *
 * Telegram, MCP and cron carry their own bearer tokens or webhook secrets (SPEC §10),
 * and answering them with an HTML redirect would break them silently — a webhook that
 * receives a 307 looks to Telegram like a delivered update.
 */
const PUBLIC_PREFIXES = [LOGIN_PATH, '/api/telegram', '/api/mcp', '/api/cron'] as const;

function isPublic(pathname: string): boolean {
  return PUBLIC_PREFIXES.some(
    (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`),
  );
}

export async function proxy(request: NextRequest): Promise<NextResponse> {
  if (process.env.AUTH_MODE !== 'passphrase') return NextResponse.next();

  const { pathname, search } = request.nextUrl;
  const secret = process.env.AUTH_SESSION_SECRET ?? '';
  const session =
    secret.length === 0
      ? null
      : await readSessionToken(secret, request.cookies.get(SESSION_COOKIE)?.value);

  if (isPublic(pathname)) {
    // Someone already signed in has no business on the login page.
    if (pathname === LOGIN_PATH && session !== null) {
      return NextResponse.redirect(new URL('/', request.url));
    }
    return NextResponse.next();
  }

  if (session !== null) return NextResponse.next();

  const login = new URL(LOGIN_PATH, request.url);
  // Come back to where they were headed, so a bookmarked dish still opens.
  if (pathname !== '/') login.searchParams.set('next', `${pathname}${search}`);

  return NextResponse.redirect(login);
}

export const config = {
  /**
   * Everything except Next's own build output.
   *
   * Nothing else is excluded, and specifically NOT "anything ending in .png".
   * That exclusion looked harmless — the usual boilerplate for letting static
   * assets through — and quietly exempted every uploaded dish photo from the gate,
   * because they are all served from `/api/dish-images/<digest>.png`. An
   * unauthenticated request for one returned the file instead of a redirect, on a
   * deployment whose whole point is being published on a domain. `public/` is empty
   * here, so the exclusion was protecting nothing at all.
   *
   * Uploaded photos therefore sit INSIDE the gate. Nothing needs them public: the
   * Telegram bot reads those files from disk rather than fetching its own URL.
   */
  matcher: ['/((?!_next/static|_next/image|favicon.ico).*)'],
};
