import { weekDates, type IsoDate } from '../dates';
import { computeDishKcal } from '../kcal';
import { createRng, weightedPick, type Rng } from '../random';
import { MAX_RATING, MIN_RATING, type DishWithIngredients, type MealType } from '../types';
import {
  fitsRemainingBudget,
  isDayWithinBand,
  passesHardConstraints,
  shoppableIngredientIds,
} from './constraints';
import { applyLeftovers, consumedServings } from './leftovers';
import { buildRatingIndex, scoreDish, type ScoringContext } from './scoring';
import {
  DEFAULT_SERVINGS_PER_MEAL,
  MAX_DAY_ATTEMPTS,
  MAX_REPAIR_SWAPS,
  TOP_CANDIDATES,
  enabledMealTypes,
  resolveWeights,
  slotKey,
  type GenerateInput,
  type GenerateResult,
  type GenerateStats,
  type PlannedSlot,
  type UnfilledSlot,
} from './types';

/**
 * Weekly menu generation (SPEC §5).
 *
 * Greedy fill + weighted random pick + repair pass, deliberately not a solver:
 * with dozens of dishes, full optimality buys nothing and costs
 * comprehensibility. What the approach does buy is variety — the same parameters
 * with a different seed give a genuinely different week.
 *
 * Two invariants hold no matter what:
 *
 * - No returned slot violates a hard constraint. When a day cannot be filled
 *   legally, the slot is reported in `unfilled`; a random dish is never
 *   substituted to make the output look complete (SPEC §5 step 4).
 * - The run is a pure function of its input, seed included. Nothing here reads a
 *   clock or calls `Math.random`.
 */

type DishKcalIndex = ReadonlyMap<number, number | null>;

type DayContext = {
  readonly date: IsoDate;
  readonly meals: readonly MealType[];
  readonly dishes: readonly DishWithIngredients[];
  readonly dishById: ReadonlyMap<number, DishWithIngredients>;
  readonly kcalPerServing: DishKcalIndex;
  readonly ratingByDishId: ReadonlyMap<number, number | null>;
  readonly lockedByKey: ReadonlyMap<string, PlannedSlot>;
  readonly dailyKcalMin: number;
  readonly dailyKcalMax: number;
  readonly servingsPerMeal: number;
  readonly minDaysBetweenRepeats: number;
  readonly weekdayMaxCookMin: number;
  readonly weights: ScoringContext['weights'];
};

type DayState = {
  readonly slots: readonly PlannedSlot[];
  readonly lastUsed: ReadonlyMap<number, IsoDate>;
  readonly usedIngredientIds: ReadonlySet<number>;
  readonly total: number;
};

type DayOutcome =
  | { readonly ok: true; readonly state: DayState }
  | { readonly ok: false; readonly reason: UnfilledSlot['reason'] };

function addDishIngredients(
  target: Set<number>,
  dish: DishWithIngredients | undefined,
): void {
  if (dish === undefined) return;
  for (const id of shoppableIngredientIds(dish)) target.add(id);
}

/** kcal a slot contributes, using cooked-versus-eaten bookkeeping. */
function slotKcal(
  slot: PlannedSlot,
  slots: readonly PlannedSlot[],
  kcalPerServing: DishKcalIndex,
): number {
  if (slot.dishId === null) return 0;
  return (kcalPerServing.get(slot.dishId) ?? 0) * consumedServings(slot, slots);
}

/**
 * Recomputes the derived state for a day from scratch.
 *
 * Called after every repair swap: recomputing three slots is cheaper than
 * unpicking incremental updates to `lastUsed` and the ingredient set, and it
 * cannot drift out of sync.
 */
function deriveDayState(
  daySlots: readonly PlannedSlot[],
  baseLastUsed: ReadonlyMap<number, IsoDate>,
  baseUsed: ReadonlySet<number>,
  context: DayContext,
): DayState {
  const lastUsed = new Map(baseLastUsed);
  const usedIngredientIds = new Set(baseUsed);

  for (const slot of daySlots) {
    if (slot.dishId === null) continue;
    lastUsed.set(slot.dishId, slot.date);
    addDishIngredients(usedIngredientIds, context.dishById.get(slot.dishId));
  }

  const total = daySlots.reduce(
    (sum, slot) => sum + slotKcal(slot, daySlots, context.kcalPerServing),
    0,
  );

  return { slots: daySlots, lastUsed, usedIngredientIds, total };
}

/** Candidates for one slot, after every hard constraint. */
function candidatesFor(
  context: DayContext,
  mealType: MealType,
  lastUsed: ReadonlyMap<number, IsoDate>,
  remaining: number,
  slotsAfterThis: number,
): readonly DishWithIngredients[] {
  return context.dishes.filter((dish) => {
    if (
      !passesHardConstraints(dish, {
        date: context.date,
        mealType,
        minDaysBetweenRepeats: context.minDaysBetweenRepeats,
        lastUsed,
      })
    ) {
      return false;
    }

    // A dish with no computable energy cannot be checked against the calorie
    // band, and inventing a number would defeat the point of the band.
    const perServing = context.kcalPerServing.get(dish.id);
    if (perServing === null || perServing === undefined) return false;

    return fitsRemainingBudget(perServing * context.servingsPerMeal, {
      remaining,
      slotsAfterThis,
    });
  });
}

/** Ranks candidates and draws one, weighted by score. */
function pickDish(
  candidates: readonly DishWithIngredients[],
  context: DayContext,
  scoringContext: ScoringContext,
  rng: Rng,
): DishWithIngredients | null {
  const scored = candidates
    .map((dish) => ({
      dish,
      score: scoreDish(dish, scoringContext, rng() * context.weights.jitter).total,
    }))
    // Tie-break on id so ranking is total and the run stays reproducible.
    .sort((a, b) => b.score - a.score || a.dish.id - b.dish.id)
    .slice(0, TOP_CANDIDATES);

  const chosen = weightedPick(rng, scored, (entry) => entry.score);
  return chosen?.dish ?? null;
}

/**
 * Lifts a day up to `dailyKcalMin` by swapping in heavier dishes.
 *
 * Swaps the lightest slot first: it has the most room to grow without pushing the
 * day over the maximum.
 */
function repairDay(
  state: DayState,
  baseLastUsed: ReadonlyMap<number, IsoDate>,
  baseUsed: ReadonlySet<number>,
  context: DayContext,
  rng: Rng,
): DayState {
  let current = state;

  for (let attempt = 0; attempt < MAX_REPAIR_SWAPS; attempt += 1) {
    if (current.total >= context.dailyKcalMin) return current;

    const replaceable = current.slots
      .filter((slot) => !slot.isLocked && slot.coveredBySlotKey === null)
      .sort(
        (a, b) =>
          slotKcal(a, current.slots, context.kcalPerServing) -
          slotKcal(b, current.slots, context.kcalPerServing),
      );

    let improved: DayState | null = null;

    for (const slot of replaceable) {
      const withoutSlot = current.slots.filter((entry) => entry !== slot);
      const stateWithout = deriveDayState(withoutSlot, baseLastUsed, baseUsed, context);
      const headroom = context.dailyKcalMax - stateWithout.total;

      const candidates = candidatesFor(
        context,
        slot.mealType,
        stateWithout.lastUsed,
        headroom,
        0,
      ).filter((dish) => {
        const perServing = context.kcalPerServing.get(dish.id) ?? 0;
        const currentKcal = slotKcal(slot, current.slots, context.kcalPerServing);
        return perServing * context.servingsPerMeal > currentKcal;
      });

      if (candidates.length === 0) continue;

      const scoringContext: ScoringContext = {
        weights: context.weights,
        date: context.date,
        weekdayMaxCookMin: context.weekdayMaxCookMin,
        usedIngredientIds: stateWithout.usedIngredientIds,
        lastUsed: stateWithout.lastUsed,
        ratingByDishId: context.ratingByDishId,
      };

      const chosen = pickDish(candidates, context, scoringContext, rng);
      if (chosen === null) continue;

      const swapped = current.slots.map((entry) =>
        entry === slot ? { ...entry, dishId: chosen.id } : entry,
      );
      improved = deriveDayState(swapped, baseLastUsed, baseUsed, context);
      break;
    }

    if (improved === null) return current;
    current = improved;
  }

  return current;
}

/** Fills one day, retrying with a fresh random path when it dead-ends. */
function fillDay(
  context: DayContext,
  baseLastUsed: ReadonlyMap<number, IsoDate>,
  baseUsed: ReadonlySet<number>,
  rng: Rng,
): DayOutcome {
  let lastReason: UnfilledSlot['reason'] = 'no_candidates';

  for (let attempt = 0; attempt < MAX_DAY_ATTEMPTS; attempt += 1) {
    const lastUsed = new Map(baseLastUsed);
    const usedIngredientIds = new Set(baseUsed);
    const slots: PlannedSlot[] = [];
    let remaining = context.dailyKcalMax;
    let dead = false;

    for (let index = 0; index < context.meals.length; index += 1) {
      const mealType = context.meals[index]!;
      const locked = context.lockedByKey.get(slotKey(context.date, mealType));

      if (locked !== undefined) {
        slots.push(locked);
        if (locked.dishId !== null) {
          const perServing = context.kcalPerServing.get(locked.dishId) ?? 0;
          remaining -= perServing * locked.servings;
          lastUsed.set(locked.dishId, context.date);
          addDishIngredients(usedIngredientIds, context.dishById.get(locked.dishId));
        }
        continue;
      }

      const candidates = candidatesFor(
        context,
        mealType,
        lastUsed,
        remaining,
        context.meals.length - index - 1,
      );

      if (candidates.length === 0) {
        lastReason = remaining < context.dailyKcalMax ? 'kcal_budget' : 'no_candidates';
        dead = true;
        break;
      }

      const scoringContext: ScoringContext = {
        weights: context.weights,
        date: context.date,
        weekdayMaxCookMin: context.weekdayMaxCookMin,
        usedIngredientIds,
        lastUsed,
        ratingByDishId: context.ratingByDishId,
      };

      const chosen = pickDish(candidates, context, scoringContext, rng);
      if (chosen === null) {
        lastReason = 'no_candidates';
        dead = true;
        break;
      }

      slots.push({
        date: context.date,
        mealType,
        dishId: chosen.id,
        servings: context.servingsPerMeal,
        coveredBySlotKey: null,
        isLocked: false,
      });

      remaining -= (context.kcalPerServing.get(chosen.id) ?? 0) * context.servingsPerMeal;
      lastUsed.set(chosen.id, context.date);
      addDishIngredients(usedIngredientIds, chosen);
    }

    if (dead) continue;

    const filled = deriveDayState(slots, baseLastUsed, baseUsed, context);
    const repaired = repairDay(filled, baseLastUsed, baseUsed, context, rng);

    if (isDayWithinBand(repaired.total, context.dailyKcalMin, context.dailyKcalMax)) {
      return { ok: true, state: repaired };
    }
    lastReason = 'kcal_budget';
  }

  return { ok: false, reason: lastReason };
}

function buildStats(
  slots: readonly PlannedSlot[],
  dishById: ReadonlyMap<number, DishWithIngredients>,
  kcalPerServing: DishKcalIndex,
  dates: readonly IsoDate[],
  skippedUncomputableDishes: readonly number[],
): GenerateStats {
  const distinct = new Set<number>();
  let mentions = 0;

  for (const slot of slots) {
    // Covered slots cook nothing, so they buy nothing.
    if (slot.dishId === null || slot.coveredBySlotKey !== null) continue;

    const dish = dishById.get(slot.dishId);
    if (dish === undefined) continue;

    for (const id of shoppableIngredientIds(dish)) {
      distinct.add(id);
      mentions += 1;
    }
  }

  const kcalByDate = new Map<IsoDate, number>();
  for (const date of dates) {
    kcalByDate.set(
      date,
      slots
        .filter((slot) => slot.date === date)
        .reduce((sum, slot) => sum + slotKcal(slot, slots, kcalPerServing), 0),
    );
  }

  return {
    filledSlots: slots.filter((slot) => slot.dishId !== null).length,
    coveredSlots: slots.filter((slot) => slot.coveredBySlotKey !== null).length,
    distinctIngredients: distinct.size,
    overlapRatio: mentions === 0 ? 0 : 1 - distinct.size / mentions,
    kcalByDate,
    skippedUncomputableDishes,
  };
}

export function generateMenu(input: GenerateInput): GenerateResult {
  const { params } = input;
  const weights = resolveWeights(params.weights);
  const rng = createRng(input.seed);
  const dates = weekDates(params.weekStart);
  const meals = enabledMealTypes(params);

  // Stable order: the seeded draw is only reproducible over a fixed sequence.
  const dishes = [...input.dishes].sort((a, b) => a.id - b.id);
  const dishById = new Map(dishes.map((dish) => [dish.id, dish]));

  const kcalPerServing = new Map<number, number | null>();
  const skippedUncomputableDishes: number[] = [];
  for (const dish of dishes) {
    const perServing = computeDishKcal(dish).perServing;
    kcalPerServing.set(dish.id, perServing);
    if (perServing === null) skippedUncomputableDishes.push(dish.id);
  }

  const context: Omit<DayContext, 'date'> = {
    meals,
    dishes,
    dishById,
    kcalPerServing,
    ratingByDishId: buildRatingIndex(input.ratings, MIN_RATING, MAX_RATING),
    lockedByKey: new Map(
      input.lockedSlots.map((slot) => [slotKey(slot.date, slot.mealType), slot]),
    ),
    dailyKcalMin: params.dailyKcalMin,
    dailyKcalMax: params.dailyKcalMax,
    servingsPerMeal: params.servingsPerMeal || DEFAULT_SERVINGS_PER_MEAL,
    minDaysBetweenRepeats: params.minDaysBetweenRepeats,
    weekdayMaxCookMin: params.weekdayMaxCookMin,
    weights,
  };

  // Locked slots constrain repeat spacing and already contribute ingredients.
  let lastUsed: ReadonlyMap<number, IsoDate> = new Map(input.lastUsedByDishId);
  const seedUsed = new Set<number>();
  for (const locked of input.lockedSlots) {
    if (locked.dishId === null) continue;
    lastUsed = new Map(lastUsed).set(locked.dishId, locked.date);
    addDishIngredients(seedUsed, dishById.get(locked.dishId));
  }
  let usedIngredientIds: ReadonlySet<number> = seedUsed;

  const allSlots: PlannedSlot[] = [];
  const unfilled: UnfilledSlot[] = [];

  for (const date of dates) {
    const outcome = fillDay({ ...context, date }, lastUsed, usedIngredientIds, rng);

    if (!outcome.ok) {
      // Keep the locked slots for this day; report the rest as unfilled rather
      // than filling them in violation of a constraint.
      for (const mealType of meals) {
        const locked = context.lockedByKey.get(slotKey(date, mealType));
        if (locked !== undefined) {
          allSlots.push(locked);
          continue;
        }
        allSlots.push({
          date,
          mealType,
          dishId: null,
          servings: context.servingsPerMeal,
          coveredBySlotKey: null,
          isLocked: false,
        });
        unfilled.push({ date, mealType, reason: outcome.reason });
      }
      continue;
    }

    allSlots.push(...outcome.state.slots);
    lastUsed = outcome.state.lastUsed;
    usedIngredientIds = outcome.state.usedIngredientIds;
  }

  const slots = params.allowLeftovers
    ? applyLeftovers({
        slots: allSlots,
        dishById,
        kcalPerServing,
        dailyKcalMin: params.dailyKcalMin,
        dailyKcalMax: params.dailyKcalMax,
      })
    : allSlots;

  return {
    weekStart: params.weekStart,
    slots,
    unfilled,
    stats: buildStats(slots, dishById, kcalPerServing, dates, skippedUncomputableDishes),
  };
}

export { consumedServings } from './leftovers';
export * from './types';
