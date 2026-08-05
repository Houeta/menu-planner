import type { IsoDate } from '../dates';
import type {
  DishWithIngredients,
  GenerateParams,
  GeneratorWeights,
  MealType,
  Rating,
} from '../types';

/**
 * Generator vocabulary and tuning constants (SPEC §5).
 *
 * Weights live in one place so they can be reasoned about together; every one can
 * be overridden per run through `GenerateParams.weights`.
 */

export const DEFAULT_WEIGHTS: GeneratorWeights = {
  rating: 1.0,
  /**
   * The most important component after rating. Without it the generator produces
   * 21 dishes with 60 different ingredients: three times the shopping bill, half
   * of it thrown away.
   */
  overlap: 0.8,
  variety: 0.4,
  time: 0.3,
  perish: 0.5,
  jitter: 0.15,
};

export const DEFAULT_MIN_DAYS_BETWEEN_REPEATS = 10;
export const DEFAULT_WEEKDAY_MAX_COOK_MIN = 40;
export const DEFAULT_SERVINGS_PER_MEAL = 2;

/** Candidates considered by the weighted pick, after ranking (SPEC §5). */
export const TOP_CANDIDATES = 5;

/** Fresh random paths tried before a day is declared unfillable. */
export const MAX_DAY_ATTEMPTS = 20;

/** Swap attempts made to lift a day up to `dailyKcalMin`. */
export const MAX_REPAIR_SWAPS = 10;

/** Calories held back per unfilled slot so early slots cannot eat the budget. */
export const MIN_SLOT_KCAL_RESERVE = 150;

/** Days after which the variety bonus saturates. */
export const VARIETY_SATURATION_DAYS = 28;

/** At or below this shelf life an ingredient counts as perishable. */
export const PERISHABLE_SHELF_LIFE_DAYS = 5;

/** A dish must take longer than this to be worth planning as leftovers. */
export const LEFTOVER_MIN_COOK_MIN = 45;

/** How far ahead leftovers may reach. */
export const LEFTOVER_MAX_DAYS_AHEAD = 2;

/** Slots one cooking session may cover (SPEC §5). */
export const MAX_COVERED_SLOTS_PER_DISH = 2;

/**
 * Score assumed for a dish nobody has rated.
 *
 * Neutral rather than zero: an unrated dish is unknown, not disliked, and zeroing
 * it would keep new dishes permanently out of the rotation.
 */
export const NEUTRAL_RATING = 0.5;

/**
 * A slot as the generator sees it.
 *
 * Slots are addressed by `date|mealType` because generation happens before
 * anything is written — there are no row ids yet for `covered_by_slot_id` to
 * reference. The service resolves keys to ids when it persists the menu.
 */
export type PlannedSlot = {
  readonly date: IsoDate;
  readonly mealType: MealType;
  readonly dishId: number | null;
  readonly servings: number;
  /** `date|mealType` of the slot whose leftovers cover this meal. */
  readonly coveredBySlotKey: string | null;
  readonly isLocked: boolean;
};

export function slotKey(date: IsoDate, mealType: MealType): string {
  return `${date}|${mealType}`;
}

export type UnfilledSlot = {
  readonly date: IsoDate;
  readonly mealType: MealType;
  readonly reason: 'no_candidates' | 'kcal_budget';
};

/**
 * The only rating fields scoring reads. A full `Rating` satisfies it structurally.
 *
 * Narrower than `Rating` on purpose: the generator averages both people's scores
 * and has no interest in who gave them, so it should not demand a `userId` it will
 * never look at.
 */
export type DishRating = Pick<Rating, 'dishId' | 'score'>;

export type GenerateInput = {
  readonly params: GenerateParams;
  readonly dishes: readonly DishWithIngredients[];
  readonly ratings: readonly DishRating[];
  /** Last date each dish was used, from previous weeks; drives repeat spacing. */
  readonly lastUsedByDishId: ReadonlyMap<number, IsoDate>;
  /** Slots pinned by hand. Regeneration leaves them exactly as they are. */
  readonly lockedSlots: readonly PlannedSlot[];
  /** Fixing this makes the run reproducible (SPEC §12). */
  readonly seed: number;
};

export type GenerateStats = {
  readonly filledSlots: number;
  readonly coveredSlots: number;
  /** Distinct non-pantry ingredients across the week. Lower is cheaper. */
  readonly distinctIngredients: number;
  /** Ingredient reuse: 1 - distinct / total mentions. Higher is better. */
  readonly overlapRatio: number;
  readonly kcalByDate: ReadonlyMap<IsoDate, number>;
  /** Dishes skipped because their energy could not be computed at all. */
  readonly skippedUncomputableDishes: readonly number[];
};

export type GenerateResult = {
  readonly weekStart: IsoDate;
  readonly slots: readonly PlannedSlot[];
  /** Empty on a complete week. Never filled by ignoring a constraint. */
  readonly unfilled: readonly UnfilledSlot[];
  readonly stats: GenerateStats;
};

/** Applies defaults to a partial parameter set. */
export function resolveWeights(overrides?: Partial<GeneratorWeights>): GeneratorWeights {
  return { ...DEFAULT_WEIGHTS, ...overrides };
}

/** Meal types to plan, in day order. */
export function enabledMealTypes(params: GenerateParams): readonly MealType[] {
  return params.slots.filter((slot) => slot.enabled).map((slot) => slot.mealType);
}
