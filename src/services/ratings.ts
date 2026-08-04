import { and, eq } from 'drizzle-orm';

import { getDb } from '@/db/client';
import { ratings } from '@/db/schema';
import { MAX_RATING, MIN_RATING, type Rating } from '@/domain/types';
import type { RateDishByIdInput, RateDishInput } from '@/schemas/rating';
import { InvalidInputError } from './errors';
import { requireDishById, requireDishByName } from './dishes';
import { requireUserByName } from './users';

/**
 * Dish ratings — one score per person per dish.
 *
 * The generator weights candidates by the average of the two scores (SPEC §5), so
 * this is the highest-leverage input a person gives the system. Writes are upserts
 * because re-rating is the normal case, not an edge case.
 */

export async function listRatings(): Promise<readonly Rating[]> {
  const db = await getDb();
  return db.select().from(ratings);
}

export async function listRatingsForDish(dishId: number): Promise<readonly Rating[]> {
  const db = await getDb();
  return db.select().from(ratings).where(eq(ratings.dishId, dishId));
}

export async function listRatingsForUser(userId: number): Promise<readonly Rating[]> {
  const db = await getDb();
  return db.select().from(ratings).where(eq(ratings.userId, userId));
}

/**
 * The database column is a plain INTEGER, so the range lives here.
 *
 * Zod already checks it on the way in from every entry point; this guards the
 * internal callers (seed script, bot callbacks) that construct scores directly.
 */
function assertScoreInRange(score: number): void {
  if (!Number.isInteger(score) || score < MIN_RATING || score > MAX_RATING) {
    throw new InvalidInputError(
      `Оцінка має бути цілим числом від ${MIN_RATING} до ${MAX_RATING}`,
      { score: [`Отримано: ${score}`] },
    );
  }
}

export async function rateDishById(input: RateDishByIdInput): Promise<Rating> {
  assertScoreInRange(input.score);
  await requireDishById(input.dishId);

  const db = await getDb();
  const [row] = await db
    .insert(ratings)
    .values({ userId: input.userId, dishId: input.dishId, score: input.score })
    .onConflictDoUpdate({
      target: [ratings.userId, ratings.dishId],
      set: { score: input.score },
    })
    .returning();

  if (row === undefined) throw new Error('Rating upsert returned no row');
  return row;
}

/** Name-based entry point used by MCP `rate_dish` and the bot. */
export async function rateDish(input: RateDishInput): Promise<Rating> {
  const user = await requireUserByName(input.userName);
  const dish = await requireDishByName(input.dishName);

  return rateDishById({ userId: user.id, dishId: dish.dish.id, score: input.score });
}

export async function clearRating(userId: number, dishId: number): Promise<void> {
  const db = await getDb();
  await db
    .delete(ratings)
    .where(and(eq(ratings.userId, userId), eq(ratings.dishId, dishId)));
}

/**
 * Average score in [0, 1], or `null` when nobody has rated the dish.
 *
 * Normalised because the generator combines it with other 0..1 components; `null`
 * stays distinct from "rated badly" so an unrated dish is not penalised for being
 * new.
 */
export function normalizedAverageRating(dishRatings: readonly Rating[]): number | null {
  if (dishRatings.length === 0) return null;

  const total = dishRatings.reduce((sum, rating) => sum + rating.score, 0);
  const average = total / dishRatings.length;
  return (average - MIN_RATING) / (MAX_RATING - MIN_RATING);
}
