import type { IsoDate } from '../dates';
import { computeDishKcal } from '../kcal';
import { createRng, weightedPick } from '../random';
import {
  MAX_RATING,
  MIN_RATING,
  type DishWithIngredients,
  type GenerateParams,
  type MealType,
} from '../types';
import { fitsRemainingBudget, passesHardConstraints, shoppableIngredientIds } from './constraints';
import { consumedServings } from './leftovers';
import { buildRatingIndex, scoreDish, type ScoringContext } from './scoring';
import {
  TOP_CANDIDATES,
  resolveWeights,
  slotKey,
  type DishRating,
  type PlannedSlot,
} from './types';

/**
 * Replacing a single slot (SPEC §7: "заміна однієї страви не має вимагати
 * перегенерації тижня").
 *
 * Regenerating the week to change one dinner would throw away every other choice
 * the person has already accepted — including slots they deliberately left alone.
 * So this scores candidates for one slot using the rest of the week as fixed
 * context, and applies exactly the same hard constraints as full generation.
 */

export type ReplaceSlotInput = {
  readonly params: GenerateParams;
  readonly dishes: readonly DishWithIngredients[];
  readonly ratings: readonly DishRating[];
  readonly lastUsedByDishId: ReadonlyMap<number, IsoDate>;
  /** Every slot of the week, including the one being replaced. */
  readonly slots: readonly PlannedSlot[];
  readonly date: IsoDate;
  readonly mealType: MealType;
  readonly seed: number;
};

/**
 * A new dish for the slot, or `null` when nothing legal is available.
 *
 * The dish currently in the slot is excluded: "another option" that returns the
 * same dish is not an answer, it is a broken button.
 */
export function pickSlotReplacement(input: ReplaceSlotInput): number | null {
  const { params } = input;
  const weights = resolveWeights(params.weights);
  const rng = createRng(input.seed);
  const targetKey = slotKey(input.date, input.mealType);

  const target = input.slots.find(
    (slot) => slotKey(slot.date, slot.mealType) === targetKey,
  );
  if (target === undefined || target.isLocked) return null;

  const dishById = new Map(input.dishes.map((dish) => [dish.id, dish]));
  const kcalPerServing = new Map(
    input.dishes.map((dish) => [dish.id, computeDishKcal(dish).perServing]),
  );

  // Everything except the slot being replaced is fixed context.
  const otherSlots = input.slots.filter(
    (slot) => slotKey(slot.date, slot.mealType) !== targetKey,
  );

  const lastUsed = new Map(input.lastUsedByDishId);
  const usedIngredientIds = new Set<number>();
  for (const slot of otherSlots) {
    if (slot.dishId === null) continue;
    lastUsed.set(slot.dishId, slot.date);

    const dish = dishById.get(slot.dishId);
    if (dish === undefined || slot.coveredBySlotKey !== null) continue;
    for (const id of shoppableIngredientIds(dish)) usedIngredientIds.add(id);
  }

  const consumedElsewhereToday = otherSlots
    .filter((slot) => slot.date === input.date)
    .reduce((sum, slot) => {
      if (slot.dishId === null) return sum;
      const perServing = kcalPerServing.get(slot.dishId) ?? 0;
      return sum + perServing * consumedServings(slot, input.slots);
    }, 0);

  const remaining = params.dailyKcalMax - consumedElsewhereToday;
  const servings = target.servings > 0 ? target.servings : params.servingsPerMeal;

  const candidates = input.dishes.filter((dish) => {
    if (dish.id === target.dishId) return false;

    if (
      !passesHardConstraints(dish, {
        date: input.date,
        mealType: input.mealType,
        minDaysBetweenRepeats: params.minDaysBetweenRepeats,
        lastUsed,
      })
    ) {
      return false;
    }

    const perServing = kcalPerServing.get(dish.id);
    if (perServing === null || perServing === undefined) return false;

    return fitsRemainingBudget(perServing * servings, {
      remaining,
      slotsAfterThis: 0,
    });
  });

  if (candidates.length === 0) return null;

  const scoringContext: ScoringContext = {
    weights,
    date: input.date,
    weekdayMaxCookMin: params.weekdayMaxCookMin,
    usedIngredientIds,
    lastUsed,
    ratingByDishId: buildRatingIndex(input.ratings, MIN_RATING, MAX_RATING),
  };

  const ranked = candidates
    .map((dish) => ({
      dish,
      score: scoreDish(dish, scoringContext, rng() * weights.jitter).total,
    }))
    .sort((a, b) => b.score - a.score || a.dish.id - b.dish.id)
    .slice(0, TOP_CANDIDATES);

  return weightedPick(rng, ranked, (entry) => entry.score)?.dish.id ?? null;
}
