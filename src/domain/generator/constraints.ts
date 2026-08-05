import { diffInDays, type IsoDate } from '../dates';
import type { DishWithIngredients, MealType } from '../types';
import { MIN_SLOT_KCAL_RESERVE } from './types';

/**
 * The hard constraints from SPEC §5. Violating any of these is a bug, not a
 * preference, so they are a filter applied before scoring rather than a penalty.
 *
 * 1. The dish is served at this meal type.
 * 2. It has not been used within `minDaysBetweenRepeats`.
 * 3. The day's calories stay inside [min, max]  — see `fitsRemainingBudget`.
 * 4. Locked slots are untouched                — handled by the orchestrator.
 * 5. Archived dishes are never used.
 */

export type RepeatContext = {
  readonly date: IsoDate;
  readonly mealType: MealType;
  readonly minDaysBetweenRepeats: number;
  /** Last use per dish: previous weeks plus what this run has already committed. */
  readonly lastUsed: ReadonlyMap<number, IsoDate>;
};

/** Constraints 1, 2 and 5. */
export function passesHardConstraints(
  dish: DishWithIngredients,
  context: RepeatContext,
): boolean {
  if (dish.isArchived) return false;
  if (!dish.mealTypes.includes(context.mealType)) return false;

  const last = context.lastUsed.get(dish.id);
  if (last === undefined) return true;

  // Absolute value: history lies in the past, but a locked slot later in the same
  // week lies in the future, and both constrain spacing.
  return Math.abs(diffInDays(last, context.date)) >= context.minDaysBetweenRepeats;
}

export type BudgetContext = {
  /** Calories still available today. */
  readonly remaining: number;
  /** Slots after this one that still need filling today. */
  readonly slotsAfterThis: number;
};

/**
 * Constraint 3, applied forward.
 *
 * A dish is only a candidate if it leaves enough of the day's budget for the
 * remaining meals. Without the reserve, a greedy pick for breakfast can consume
 * the whole allowance and leave dinner with no legal candidate — which shows up
 * as a spurious "day unfillable" rather than as the real cause.
 */
export function fitsRemainingBudget(kcalPerServing: number, context: BudgetContext): boolean {
  const reserve = context.slotsAfterThis * MIN_SLOT_KCAL_RESERVE;
  return kcalPerServing + reserve <= context.remaining;
}

/** Whether a finished day satisfies constraint 3. */
export function isDayWithinBand(
  total: number,
  dailyKcalMin: number,
  dailyKcalMax: number,
): boolean {
  return total >= dailyKcalMin && total <= dailyKcalMax;
}

/**
 * Non-pantry ingredient ids a dish would actually put on the shopping list.
 *
 * Pantry staples are excluded from every ingredient-based calculation: salt and
 * oil are always in the cupboard, so counting them as "overlap" would award a
 * bonus that means nothing (SPEC §5).
 */
export function shoppableIngredientIds(dish: DishWithIngredients): readonly number[] {
  return dish.ingredients
    .filter((line) => !line.isOptional && !line.ingredient.isPantryStaple)
    .map((line) => line.ingredientId);
}
