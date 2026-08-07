/**
 * Signed session cookie for `AUTH_MODE=passphrase` (SPEC §10).
 *
 * The whole authentication story is one shared passphrase and a "who is this"
 * choice, so the session only ever carries a user id and an expiry. It is signed
 * rather than encrypted: nothing in it is secret, and the only property that
 * matters is that a browser cannot mint one.
 *
 * Signing uses Web Crypto rather than `node:crypto` on purpose — `src/middleware.ts`
 * verifies the same cookie, and middleware runs on the Edge runtime where the Node
 * built-in does not exist. One implementation, both call sites.
 */

export const SESSION_COOKIE = 'mp_session';

/** Long enough that a phone in a kitchen is not asked to log in again weekly. */
export const SESSION_MAX_AGE_SECONDS = 60 * 60 * 24 * 90;

export type SessionPayload = {
  /** `users.id` of whoever is signed in. */
  readonly uid: number;
  /** Unix seconds after which the session is refused. */
  readonly exp: number;
};

function toBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromBase64Url(value: string): Uint8Array | null {
  const padded = value.replace(/-/g, '+').replace(/_/g, '/');
  try {
    const binary = atob(padded.padEnd(Math.ceil(padded.length / 4) * 4, '='));
    return Uint8Array.from(binary, (char) => char.charCodeAt(0));
  } catch {
    return null;
  }
}

const encoder = new TextEncoder();

async function importKey(secret: string): Promise<CryptoKey> {
  return crypto.subtle.importKey(
    'raw',
    encoder.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign', 'verify'],
  );
}

/**
 * Constant-time byte comparison.
 *
 * `crypto.subtle.verify` would do this for us, but keeping `sign` as the single
 * primitive means the token issued and the token checked can never be produced by
 * two subtly different code paths.
 */
function equalBytes(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let difference = 0;
  for (const [index, byte] of a.entries()) difference |= byte ^ (b[index] ?? 0);
  return difference === 0;
}

async function sign(secret: string, body: string): Promise<string> {
  const key = await importKey(secret);
  const signature = await crypto.subtle.sign('HMAC', key, encoder.encode(body));
  return toBase64Url(new Uint8Array(signature));
}

/** Encodes and signs a session. The result goes straight into a cookie value. */
export async function createSessionToken(
  secret: string,
  userId: number,
  nowSeconds: number = Math.floor(Date.now() / 1000),
): Promise<string> {
  const payload: SessionPayload = {
    uid: userId,
    exp: nowSeconds + SESSION_MAX_AGE_SECONDS,
  };
  const body = toBase64Url(encoder.encode(JSON.stringify(payload)));
  return `${body}.${await sign(secret, body)}`;
}

/**
 * Verifies a token and returns its payload, or `null` for anything unusable.
 *
 * Every failure — malformed, wrong signature, expired — collapses to `null`. A
 * caller can do nothing different with the distinction, and reporting which check
 * failed would tell an attacker which half of the token to keep working on.
 */
export async function readSessionToken(
  secret: string,
  token: string | undefined,
  nowSeconds: number = Math.floor(Date.now() / 1000),
): Promise<SessionPayload | null> {
  if (token === undefined || token.length === 0) return null;

  const separator = token.lastIndexOf('.');
  if (separator <= 0) return null;

  const body = token.slice(0, separator);
  const signature = fromBase64Url(token.slice(separator + 1));
  if (signature === null) return null;

  const expected = fromBase64Url(await sign(secret, body));
  if (expected === null || !equalBytes(signature, expected)) return null;

  const decoded = fromBase64Url(body);
  if (decoded === null) return null;

  try {
    const parsed: unknown = JSON.parse(new TextDecoder().decode(decoded));
    if (typeof parsed !== 'object' || parsed === null) return null;

    const { uid, exp } = parsed as { uid?: unknown; exp?: unknown };
    if (typeof uid !== 'number' || !Number.isInteger(uid) || uid <= 0) return null;
    if (typeof exp !== 'number' || exp <= nowSeconds) return null;

    return { uid, exp };
  } catch {
    return null;
  }
}

/**
 * Compares a submitted passphrase with the configured one without short-circuiting.
 *
 * Length is allowed to leak — it always does, over a network — but the content
 * comparison must not stop at the first differing character.
 */
export function passphraseMatches(expected: string, submitted: string): boolean {
  const a = encoder.encode(expected);
  const b = encoder.encode(submitted);
  if (a.length !== b.length) {
    // Still run a full comparison so the timing does not depend on the guess.
    equalBytes(a, a);
    return false;
  }
  return equalBytes(a, b);
}
