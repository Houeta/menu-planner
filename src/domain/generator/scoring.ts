import { diffInDays, isWeekend, type IsoDate } from '../dates';
import type { DishWithIngredients, GeneratorWeights } from '../types';
import { shoppableIngredientIds } from './constraints';
import {
  NEUTRAL_RATING,
  PERISHABLE_SHELF_LIFE_DAYS,
  VARIETY_SATURATION_DAYS,
} from './types';

/**
 * Candidate scoring (SPEC §5):
 *
 *   score = W_RATING  * normalisedRating
 *         + W_OVERLAP * ingredientOverlapRatio
 *         + W_VARIETY * varietyBonus
 *         - W_TIME    * cookTimePenalty
 *         - W_PERISH  * perishableRisk
 *         + jitter
 *
 * Every component is in [0, 1] so the weights are directly comparable.
 */

function clamp01(value: number): number {
  if (value < 0) return 0;
  if (value > 1) return 1;
  return value;
}

/**
 * Share of a dish's shoppable ingredients already committed this week.
 *
 * The economic core of the generator: reusing ingredients is what keeps a week
 * from requiring sixty different items, half of which spoil. A dish made
 * entirely of pantry staples scores 0 rather than 1 — it has nothing to share, so
 * it should not win a bonus for it.
 */
export function ingredientOverlapRatio(
  dish: DishWithIngredients,
  usedIngredientIds: ReadonlySet<number>,
): number {
  const ids = shoppableIngredientIds(dish);
  if (ids.length === 0) return 0;

  const shared = ids.filter((id) => usedIngredientIds.has(id)).length;
  return shared / ids.length;
}

/**
 * Grows with time since the dish was last eaten, saturating at four weeks.
 *
 * Capped so a long-forgotten dish nobody likes cannot displace a favourite: at
 * the default weights the whole bonus is worth 0.4, against 1.0 for rating.
 */
export function varietyBonus(
  dish: DishWithIngredients,
  date: IsoDate,
  lastUsed: ReadonlyMap<number, IsoDate>,
): number {
  const last = lastUsed.get(dish.id);
  if (last === undefined) return 1;

  const days = Math.abs(diffInDays(last, date));
  return clamp01(days / VARIETY_SATURATION_DAYS);
}

/**
 * Penalises dishes that take longer than the day allows.
 *
 * Weekends get double the weekday allowance — that is when a 90-minute borscht is
 * actually plausible, and the whole point of the penalty is to keep it off a
 * Tuesday.
 */
export function cookTimePenalty(
  dish: DishWithIngredients,
  date: IsoDate,
  weekdayMaxCookMin: number,
): number {
  const allowance = isWeekend(date) ? weekdayMaxCookMin * 2 : weekdayMaxCookMin;
  if (allowance <= 0 || dish.cookTimeMin <= allowance) return 0;

  return clamp01((dish.cookTimeMin - allowance) / allowance);
}

/**
 * Penalises dragging a short-lived ingredient into the week for one dish only.
 *
 * Buying a bunch of dill to use once is the archetypal waste SPEC §5 names. The
 * measure is inherently greedy — a later dish might have used that dill — but a
 * single-pass generator cannot know, and the overlap bonus pushes in the opposite
 * direction for whatever comes next.
 */
export function perishableRisk(
  dish: DishWithIngredients,
  usedIngredientIds: ReadonlySet<number>,
): number {
  const shoppable = dish.ingredients.filter(
    (line) => !line.isOptional && !line.ingredient.isPantryStaple,
  );
  if (shoppable.length === 0) return 0;

  const orphanPerishables = shoppable.filter((line) => {
    const shelfLife = line.ingredient.shelfLifeDays;
    if (shelfLife === null || shelfLife > PERISHABLE_SHELF_LIFE_DAYS) return false;
    return !usedIngredientIds.has(line.ingredientId);
  }).length;

  return clamp01(orphanPerishables / shoppable.length);
}

export type ScoringContext = {
  readonly weights: GeneratorWeights;
  readonly date: IsoDate;
  readonly weekdayMaxCookMin: number;
  readonly usedIngredientIds: ReadonlySet<number>;
  readonly lastUsed: ReadonlyMap<number, IsoDate>;
  /** Normalised average of both people's scores, or `null` when unrated. */
  readonly ratingByDishId: ReadonlyMap<number, number | null>;
};

export type ScoreBreakdown = {
  readonly total: number;
  readonly rating: number;
  readonly overlap: number;
  readonly variety: number;
  readonly timePenalty: number;
  readonly perishRisk: number;
  readonly jitter: number;
};

/**
 * Scores one candidate. `jitter` is supplied by the caller so all randomness
 * flows from the single seeded generator and the run stays reproducible.
 */
export function scoreDish(
  dish: DishWithIngredients,
  context: ScoringContext,
  jitter: number,
): ScoreBreakdown {
  const { weights } = context;

  const rating = context.ratingByDishId.get(dish.id) ?? NEUTRAL_RATING;
  const overlap = ingredientOverlapRatio(dish, context.usedIngredientIds);
  const variety = varietyBonus(dish, context.date, context.lastUsed);
  const timePenalty = cookTimePenalty(dish, context.date, context.weekdayMaxCookMin);
  const perishRisk = perishableRisk(dish, context.usedIngredientIds);

  const total =
    weights.rating * rating +
    weights.overlap * overlap +
    weights.variety * variety -
    weights.time * timePenalty -
    weights.perish * perishRisk +
    jitter;

  return { total, rating, overlap, variety, timePenalty, perishRisk, jitter };
}

/** Normalised average rating per dish, `null` where nobody has rated it. */
export function buildRatingIndex(
  ratings: readonly { readonly dishId: number; readonly score: number }[],
  minScore: number,
  maxScore: number,
): ReadonlyMap<number, number | null> {
  const totals = new Map<number, { sum: number; count: number }>();

  for (const rating of ratings) {
    const existing = totals.get(rating.dishId);
    if (existing === undefined) {
      totals.set(rating.dishId, { sum: rating.score, count: 1 });
    } else {
      existing.sum += rating.score;
      existing.count += 1;
    }
  }

  const span = maxScore - minScore;
  const index = new Map<number, number | null>();
  for (const [dishId, { sum, count }] of totals) {
    const average = sum / count;
    index.set(dishId, span === 0 ? NEUTRAL_RATING : clamp01((average - minScore) / span));
  }
  return index;
}
