/**
 * Calorie computation (SPEC §3, §4).
 *
 * Two rules drive every decision here:
 *
 * 1. Per-serving kcal is a DERIVED value, never stored, except for the explicit
 *    `kcalOverride` escape hatch.
 * 2. An unknown `kcalPer100` is not zero. Substituting zero would silently
 *    understate a dish and let the generator build a week that looks in budget
 *    but is not. Unknown ingredients are reported so the UI can say so out loud.
 */

import { roundTo, toEnergyBasis, type ConversionWarning } from './units';
import type { DishWithIngredients } from './types';

/** Where a kcal figure came from — surfaced in the UI so numbers are not oversold. */
export type KcalSource = 'override' | 'computed' | 'unknown';

export type UnknownKcalIngredient = {
  readonly ingredientId: number;
  readonly canonicalName: string;
  readonly reason: 'no_kcal_per_100' | 'unconvertible_amount';
};

export type DishKcal = {
  /** kcal for one serving. `null` only when nothing at all could be computed. */
  readonly perServing: number | null;
  /** kcal for `servings` servings. */
  readonly total: number | null;
  /** True when every counted ingredient contributed a known value. */
  readonly isComplete: boolean;
  /** Non-empty means the figure is a LOWER BOUND — the UI must mark it. */
  readonly unknown: readonly UnknownKcalIngredient[];
  readonly source: KcalSource;
  readonly warnings: readonly ConversionWarning[];
};

export type KcalOptions = {
  /**
   * Whether optional ingredients count. Default `false`: they may well be left
   * out, and the shopping list omits them by the same rule (SPEC §6).
   */
  readonly includeOptional?: boolean;
};

const KCAL_REFERENCE_AMOUNT = 100;

/**
 * kcal per serving of a dish.
 *
 * `kcalOverride` is per serving and wins outright — it exists for dishes whose
 * ingredient list cannot express reality (bought bread, restaurant portion).
 */
export function computeDishKcal(
  dish: DishWithIngredients,
  options: KcalOptions = {},
): DishKcal {
  const includeOptional = options.includeOptional ?? false;

  if (dish.kcalOverride !== null) {
    return {
      perServing: roundTo(dish.kcalOverride, 0),
      total: roundTo(dish.kcalOverride * dish.baseServings, 0),
      isComplete: true,
      unknown: [],
      source: 'override',
      warnings: [],
    };
  }

  const counted = dish.ingredients.filter((line) => includeOptional || !line.isOptional);

  const unknown: UnknownKcalIngredient[] = [];
  const warnings: ConversionWarning[] = [];
  let totalKcal = 0;
  let knownCount = 0;

  for (const line of counted) {
    const { ingredient } = line;

    if (ingredient.kcalPer100 === null) {
      unknown.push({
        ingredientId: ingredient.id,
        canonicalName: ingredient.canonicalName,
        reason: 'no_kcal_per_100',
      });
      continue;
    }

    const basis = toEnergyBasis(line.amount, line.unit, ingredient);
    if (basis === null) {
      unknown.push({
        ingredientId: ingredient.id,
        canonicalName: ingredient.canonicalName,
        reason: 'unconvertible_amount',
      });
      continue;
    }

    warnings.push(...basis.warnings);
    totalKcal += (basis.amount / KCAL_REFERENCE_AMOUNT) * ingredient.kcalPer100;
    knownCount += 1;
  }

  // Nothing computable at all: report unknown rather than a confident 0.
  if (knownCount === 0) {
    return {
      perServing: null,
      total: null,
      isComplete: false,
      unknown,
      source: 'unknown',
      warnings,
    };
  }

  const servings = dish.baseServings > 0 ? dish.baseServings : 1;

  return {
    perServing: roundTo(totalKcal / servings, 0),
    total: roundTo(totalKcal, 0),
    isComplete: unknown.length === 0,
    unknown,
    source: 'computed',
    warnings,
  };
}

/**
 * kcal a menu slot contributes, scaled from the dish's base servings.
 *
 * Returns `null` when the dish has no computable energy, so callers can keep
 * "unknown" distinct from "zero" all the way up to the day total.
 */
export function scaleKcalToServings(kcal: DishKcal, servings: number): number | null {
  if (kcal.perServing === null) return null;
  return roundTo(kcal.perServing * servings, 0);
}

export type DayKcal = {
  /** Sum over slots with a computable value. */
  readonly total: number;
  /** True when every planned slot contributed a value. */
  readonly isComplete: boolean;
  /** Slots whose dish energy is unknown — the day total is a lower bound. */
  readonly unknownSlots: number;
};

/**
 * Sums the kcal of one day's slots.
 *
 * Slots covered by leftovers still count toward what is eaten that day: the food
 * is consumed even though nothing is cooked and nothing is bought.
 */
export function sumDayKcal(slotKcals: readonly (number | null)[]): DayKcal {
  let total = 0;
  let unknownSlots = 0;

  for (const value of slotKcals) {
    if (value === null) {
      unknownSlots += 1;
      continue;
    }
    total += value;
  }

  return { total: roundTo(total, 0), isComplete: unknownSlots === 0, unknownSlots };
}
