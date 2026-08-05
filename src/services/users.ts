import { randomBytes } from 'node:crypto';

import { and, asc, eq, ne } from 'drizzle-orm';

import { getDb } from '@/db/client';
import { users } from '@/db/schema';
import { normalizeName } from '@/domain/fuzzy';
import type { User } from '@/domain/types';
import { InvalidInputError, userNotFound } from './errors';

/**
 * User lookup and preferences.
 *
 * There is no authentication here — SPEC §10 delegates that to a reverse proxy.
 * This module only answers "which of the two people is this", which the dish card
 * needs for ratings and the bot needs for reminders.
 */

export async function listUsers(): Promise<readonly User[]> {
  const db = await getDb();
  return db.select().from(users).orderBy(asc(users.id));
}

export async function getUserById(id: number): Promise<User | null> {
  const db = await getDb();
  const [row] = await db.select().from(users).where(eq(users.id, id)).limit(1);
  return row ?? null;
}

/**
 * Looks a user up by name, case- and spacing-insensitively.
 *
 * SQLite's `LOWER()` only folds ASCII, so a Cyrillic name typed with different
 * capitalisation would miss. Matching happens in JS against the normalised form
 * for the same reason ingredient search does.
 */
export async function findUserByName(name: string): Promise<User | null> {
  const normalized = normalizeName(name);
  if (normalized.length === 0) return null;

  const all = await listUsers();
  return all.find((user) => normalizeName(user.name) === normalized) ?? null;
}

export async function requireUserByName(name: string): Promise<User> {
  const user = await findUserByName(name);
  if (user === null) throw userNotFound(name);
  return user;
}

export async function findUserByChatId(chatId: string): Promise<User | null> {
  const db = await getDb();
  const [row] = await db
    .select()
    .from(users)
    .where(eq(users.telegramChatId, chatId))
    .limit(1);
  return row ?? null;
}

export type UserPreferencesPatch = {
  readonly dailyKcalMin?: number | null;
  readonly dailyKcalMax?: number | null;
  readonly notifyBreakfast?: string | null;
  readonly notifyLunch?: string | null;
  readonly notifyDinner?: string | null;
  readonly telegramChatId?: string | null;
};

export async function updateUserPreferences(
  id: number,
  patch: UserPreferencesPatch,
): Promise<User> {
  const db = await getDb();
  const [row] = await db.update(users).set(patch).where(eq(users.id, id)).returning();
  if (row === undefined) throw userNotFound(id);
  return row;
}

/**
 * Creates a user if the name is not taken; used by the seed script.
 *
 * An existing user is returned untouched, band included: the seed must never
 * overwrite a target someone has since adjusted in /settings.
 */
export async function ensureUser(
  name: string,
  band: { readonly min: number | null; readonly max: number | null } = {
    min: null,
    max: null,
  },
): Promise<User> {
  const existing = await findUserByName(name);
  if (existing !== null) return existing;

  const db = await getDb();
  const [row] = await db
    .insert(users)
    .values({ name, dailyKcalMin: band.min, dailyKcalMax: band.max })
    .returning();
  if (row === undefined) throw new Error(`Failed to create user '${name}'`);
  return row;
}

// --- Telegram chat binding (SPEC §9) --------------------------------------

/**
 * Alphabet without 0/O and 1/I: this code is read off a screen and typed into a chat
 * by hand, and a misread character turns into a support conversation.
 */
const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

/**
 * Five characters over a 32-symbol alphabet — about 33.5 million codes.
 *
 * Short because it is read off a screen and typed into a chat by hand, and every
 * extra character is another chance to mistype. Five is safe here for reasons that do
 * not generalise: a code lives 15 minutes, is single-use, and is destroyed the moment
 * it is redeemed, so an attacker gets one guess per issued code rather than unlimited
 * attempts against a standing secret. Raise this if codes ever become long-lived or
 * reusable.
 */
const CODE_LENGTH = 5;
const CODE_TTL_MINUTES = 15;

function generateLinkCode(): string {
  return Array.from(
    randomBytes(CODE_LENGTH),
    (byte) => CODE_ALPHABET[byte % CODE_ALPHABET.length] ?? 'A',
  ).join('');
}

export type LinkCode = {
  readonly code: string;
  readonly expiresAt: string;
};

/**
 * Issues a fresh binding code, replacing any previous one.
 *
 * Short-lived and single-use, because redeeming it grants a chat this user's identity:
 * ratings and menu approvals are attributed to whoever holds it.
 */
export async function issueLinkCode(userId: number): Promise<LinkCode> {
  const db = await getDb();
  const code = generateLinkCode();
  const expiresAt = new Date(Date.now() + CODE_TTL_MINUTES * 60_000).toISOString();

  const [row] = await db
    .update(users)
    .set({ telegramLinkCode: code, telegramLinkCodeExpiresAt: expiresAt })
    .where(eq(users.id, userId))
    .returning();

  if (row === undefined) throw userNotFound(userId);
  return { code, expiresAt };
}

/**
 * Redeems a binding code, attaching the chat to that user.
 *
 * The code is cleared on success so it cannot be replayed. If the chat was already
 * bound to somebody else it is released first — a phone changing hands should not
 * leave two users pointing at one chat, which the unique index forbids anyway.
 */
export async function bindChatByCode(code: string, chatId: string): Promise<User> {
  const db = await getDb();
  /*
   * Everything that is not a code character is dropped, not just the outer spaces.
   * This code is read off one screen and typed into another, so it arrives with
   * stray spaces, dashes and the odd invisible character from a copy-paste. None of
   * those change which code was meant, and refusing them would look like the code
   * itself was wrong.
   */
  const normalized = code.toUpperCase().replace(/[^A-Z0-9]/g, '');

  if (normalized.length === 0) {
    throw new InvalidInputError('Порожній код привʼязки.');
  }

  const [candidate] = await db
    .select()
    .from(users)
    .where(eq(users.telegramLinkCode, normalized))
    .limit(1);

  if (candidate === undefined) {
    throw new InvalidInputError('Код не знайдено. Візьміть новий у налаштуваннях.');
  }

  const expiresAt = candidate.telegramLinkCodeExpiresAt;
  if (expiresAt === null || Date.parse(expiresAt) < Date.now()) {
    throw new InvalidInputError('Код протермінований. Візьміть новий у налаштуваннях.');
  }

  const bound = await db.transaction(async (tx) => {
    await tx
      .update(users)
      .set({ telegramChatId: null })
      .where(and(eq(users.telegramChatId, chatId), ne(users.id, candidate.id)));

    const [updated] = await tx
      .update(users)
      .set({
        telegramChatId: chatId,
        telegramLinkCode: null,
        telegramLinkCodeExpiresAt: null,
      })
      .where(eq(users.id, candidate.id))
      .returning();

    return updated;
  });

  if (bound === undefined) throw userNotFound(candidate.id);
  return bound;
}

export async function unbindChat(userId: number): Promise<User> {
  const db = await getDb();
  const [row] = await db
    .update(users)
    .set({ telegramChatId: null })
    .where(eq(users.id, userId))
    .returning();

  if (row === undefined) throw userNotFound(userId);
  return row;
}

/** Users reachable over Telegram. Anyone unbound simply receives no messages. */
export async function listBoundUsers(): Promise<readonly User[]> {
  const all = await listUsers();
  return all.filter((user) => user.telegramChatId !== null);
}
