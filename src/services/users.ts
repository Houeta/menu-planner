import { asc, eq } from 'drizzle-orm';

import { getDb } from '@/db/client';
import { users } from '@/db/schema';
import { normalizeName } from '@/domain/fuzzy';
import type { User } from '@/domain/types';
import { userNotFound } from './errors';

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
  readonly dailyKcalTarget?: number | null;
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

/** Creates a user if the name is not taken; used by the seed script. */
export async function ensureUser(name: string): Promise<User> {
  const existing = await findUserByName(name);
  if (existing !== null) return existing;

  const db = await getDb();
  const [row] = await db.insert(users).values({ name }).returning();
  if (row === undefined) throw new Error(`Failed to create user '${name}'`);
  return row;
}
