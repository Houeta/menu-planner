import { diffInDays, weekDates, type IsoDate } from './dates';
import { shoppableIngredientIds } from './generator/constraints';
import { buildRatingIndex, scoreDish, type ScoreBreakdown } from './generator/scoring';
import {
  resolveWeights,
  slotKey,
  type DishRating,
  type PlannedSlot,
} from './generator/types';
import { computeDishKcal } from './kcal';
import {
  MAX_RATING,
  MIN_RATING,
  type DishWithIngredients,
  type GeneratorWeights,
  type MealType,
} from './types';

/**
 * Assembling a week by hand, and the bento rule.
 *
 * The generator answers "what should we eat"; this module answers "help me decide".
 * That difference drives every choice here:
 *
 * - **Nothing is filtered out, only annotated.** A person choosing deliberately may
 *   well want the same dish twice, or a two-hour stew on a Tuesday. The generator
 *   treats those as hard constraints because nobody is watching; here they are
 *   `warnings`, because someone is. Silently omitting a dish from a picker reads as
 *   a bug, not as a rule.
 * - **Scoring is reused, not reimplemented.** `scoreDish` already knows what makes a
 *   dish a good fit — above all the shared-ingredient overlap that keeps a shopping
 *   list short. Manual mode surfaces that same number, so the two modes cannot drift
 *   apart in their idea of a good week.
 *
 * Bento mode is one sentence — tonight's dinner is tomorrow's lunch — applied to a
 * whole week. It is a pure `slots → slots` function so the UI can re-run it after
 * every change and get the same answer every time.
 */

/** No jitter: a ranked list that reshuffles under the cursor is unusable. */
const NO_JITTER = 0;

/** How many sittings one bento cooking session feeds: tonight, and tomorrow. */
const BENTO_SITTINGS = 2;

/** An empty week of slots, ready to be filled in by hand. */
export function emptyWeek(
  weekStart: IsoDate,
  meals: readonly MealType[],
  servingsPerMeal: number,
): readonly PlannedSlot[] {
  return weekDates(weekStart).flatMap((date) =>
    meals.map((mealType) => ({
      date,
      mealType,
      dishId: null,
      servings: servingsPerMeal,
      coveredBySlotKey: null,
      isLocked: false,
    })),
  );
}

/**
 * In bento mode, the dinner whose leftovers fill this slot — or `null`.
 *
 * Only lunches have a source, and only from the day before. The first lunch of the
 * week has none: its dinner belongs to the previous week's menu, which this week
 * cannot see, so deriving it would blank a slot rather than fill it.
 */
export function bentoSourceKeyFor(
  date: IsoDate,
  mealType: MealType,
  dates: readonly IsoDate[],
): string | null {
  if (mealType !== 'lunch') return null;

  const index = dates.indexOf(date);
  if (index <= 0) return null;

  return slotKey(dates[index - 1]!, 'dinner');
}

/**
 * Whether a slot is the person's to choose in bento mode.
 *
 * Every lunch that a dinner feeds is derived, so it is locked — item 5's "обіди
 * будуть залочені". The first lunch stays editable because nothing can derive it.
 */
export function isBentoEditable(
  date: IsoDate,
  mealType: MealType,
  dates: readonly IsoDate[],
): boolean {
  return bentoSourceKeyFor(date, mealType, dates) === null;
}

/**
 * Applies the bento rule across a week, returning a NEW slot list.
 *
 * Each dinner is cooked at double portions and the next day's lunch becomes
 * leftovers of it. Clearing or changing a dinner propagates, so a derived lunch is
 * never left stale.
 *
 * Idempotent by construction: `servings` is recomputed from the per-sitting figure
 * rather than accumulated. Re-running it must not double a double — the UI calls
 * this after every change, which would otherwise have a Monday dinner cooking for
 * sixteen by Wednesday.
 */
export function applyBento(
  slots: readonly PlannedSlot[],
  dates: readonly IsoDate[],
): readonly PlannedSlot[] {
  const byKey = new Map(slots.map((slot) => [slotKey(slot.date, slot.mealType), slot]));

  /** Portions one sitting needs, undoing any doubling already applied. */
  const perSitting = (slot: PlannedSlot): number => {
    const key = slotKey(slot.date, slot.mealType);
    const covered = slots.filter((other) => other.coveredBySlotKey === key).length;
    return covered === 0 ? slot.servings : slot.servings / (covered + 1);
  };

  /** The lunch this dinner would feed, if the week contains one. */
  const nextLunchOf = (slot: PlannedSlot): PlannedSlot | undefined => {
    if (slot.mealType !== 'dinner') return undefined;

    const index = dates.indexOf(slot.date);
    if (index < 0 || index >= dates.length - 1) return undefined;

    return byKey.get(slotKey(dates[index + 1]!, 'lunch'));
  };

  return slots.map((slot) => {
    const sourceKey = bentoSourceKeyFor(slot.date, slot.mealType, dates);

    if (sourceKey !== null) {
      const source = byKey.get(sourceKey);
      if (source?.dishId == null) {
        // Nothing to reheat — the slot goes back to being plainly empty.
        return { ...slot, dishId: null, coveredBySlotKey: null, isLocked: false };
      }
      return {
        ...slot,
        dishId: source.dishId,
        servings: perSitting(source),
        coveredBySlotKey: sourceKey,
        isLocked: true,
      };
    }

    const feedsTomorrow = slot.dishId !== null && nextLunchOf(slot) !== undefined;
    return {
      ...slot,
      servings: perSitting(slot) * (feedsTomorrow ? BENTO_SITTINGS : 1),
    };
  });
}

/** Why a candidate might not be an obvious choice. Reported, never enforced. */
export type CandidateWarning =
  /** Used again sooner than `minDaysBetweenRepeats` allows. */
  | 'repeats_too_soon'
  /** Longer than this day's cooking allowance. */
  | 'slow_to_cook'
  /** Calories cannot be computed, so it cannot be counted against the band. */
  | 'unknown_kcal';

export type SlotCandidate = {
  readonly dishId: number;
  readonly name: string;
  readonly imageUrl: string | null;
  readonly cookTimeMin: number;
  /** `null` when not computable — never 0 (SPEC §3). */
  readonly kcalPerServing: number | null;
  readonly score: ScoreBreakdown;
  /** How many of this dish's shoppable ingredients the week already needs. */
  readonly sharedIngredients: number;
  readonly warnings: readonly CandidateWarning[];
};

export type SlotCandidatesInput = {
  readonly dishes: readonly DishWithIngredients[];
  /** The week as it currently stands, including empty slots. */
  readonly slots: readonly PlannedSlot[];
  readonly ratings: readonly DishRating[];
  readonly lastUsedByDishId: ReadonlyMap<number, IsoDate>;
  readonly date: IsoDate;
  readonly mealType: MealType;
  readonly weekdayMaxCookMin: number;
  readonly minDaysBetweenRepeats: number;
  readonly weights?: Partial<GeneratorWeights>;
};

/**
 * Every dish that could go in one slot, scored and annotated, best first.
 *
 * The rest of the week is the context: ingredients already committed drive the
 * overlap score, and dishes already placed drive the repeat warning. The slot being
 * filled is excluded from that context — it is the thing being decided.
 */
export function scoreSlotCandidates(input: SlotCandidatesInput): readonly SlotCandidate[] {
  const targetKey = slotKey(input.date, input.mealType);
  const weights = resolveWeights(input.weights);

  const usedIngredientIds = new Set<number>();
  const lastUsed = new Map(input.lastUsedByDishId);
  const dishById = new Map(input.dishes.map((dish) => [dish.id, dish]));

  for (const slot of input.slots) {
    if (slot.dishId === null) continue;
    if (slotKey(slot.date, slot.mealType) === targetKey) continue;

    lastUsed.set(slot.dishId, slot.date);

    // A reheated slot cooks nothing, so it commits no ingredients.
    if (slot.coveredBySlotKey !== null) continue;
    const dish = dishById.get(slot.dishId);
    if (dish === undefined) continue;
    for (const id of shoppableIngredientIds(dish)) usedIngredientIds.add(id);
  }

  const context = {
    weights,
    date: input.date,
    weekdayMaxCookMin: input.weekdayMaxCookMin,
    usedIngredientIds,
    lastUsed,
    ratingByDishId: buildRatingIndex(input.ratings, MIN_RATING, MAX_RATING),
  };

  return input.dishes
    .filter((dish) => !dish.isArchived && dish.mealTypes.includes(input.mealType))
    .map((dish) => {
      const score = scoreDish(dish, context, NO_JITTER);
      const kcal = computeDishKcal(dish);
      const warnings: CandidateWarning[] = [];

      // `varietyBonus` saturates over four weeks, so it cannot answer "is this
      // inside the repeat window" on its own — the gap is measured directly.
      const last = lastUsed.get(dish.id);
      if (last !== undefined && Math.abs(diffInDays(last, input.date)) < input.minDaysBetweenRepeats) {
        warnings.push('repeats_too_soon');
      }

      if (score.timePenalty > 0) warnings.push('slow_to_cook');
      if (kcal.perServing === null) warnings.push('unknown_kcal');

      return {
        dishId: dish.id,
        name: dish.name,
        imageUrl: dish.imageUrl,
        cookTimeMin: dish.cookTimeMin,
        kcalPerServing: kcal.perServing,
        score,
        sharedIngredients: shoppableIngredientIds(dish).filter((id) =>
          usedIngredientIds.has(id),
        ).length,
        warnings,
      };
    })
    // Tie-break on id so the order is total and does not wobble between renders.
    .sort((a, b) => b.score.total - a.score.total || a.dishId - b.dishId);
}
