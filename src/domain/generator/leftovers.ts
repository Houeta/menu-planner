import { diffInDays } from '../dates';
import type { DishWithIngredients } from '../types';
import { isDayWithinBand } from './constraints';
import {
  LEFTOVER_MAX_DAYS_AHEAD,
  LEFTOVER_MIN_COOK_MIN,
  MAX_COVERED_SLOTS_PER_DISH,
  slotKey,
  type PlannedSlot,
} from './types';

/**
 * The leftovers pass (SPEC §5 step 3).
 *
 * Not a secondary feature: cooking once and eating three times saves more real
 * time in a kitchen than everything else in this application combined. It is
 * applied last, over a complete week, because it needs to know what is in the
 * neighbouring slots.
 *
 * Bookkeeping worth being precise about: `servings` on a source slot means TOTAL
 * COOKED, which is what the shopping list scales by. Calories eaten at that
 * sitting are therefore `servings` minus whatever the covered slots take —
 * see `consumedServings`. Without that distinction the source day would appear to
 * contain the food eaten two days later.
 */

/**
 * Servings actually eaten at a slot.
 *
 * A covered slot eats its own servings; a source slot eats what is left after its
 * covered slots have taken theirs.
 */
export function consumedServings(
  slot: PlannedSlot,
  slots: readonly PlannedSlot[],
): number {
  if (slot.coveredBySlotKey !== null) return slot.servings;

  const key = slotKey(slot.date, slot.mealType);
  const takenByLeftovers = slots
    .filter((candidate) => candidate.coveredBySlotKey === key)
    .reduce((sum, candidate) => sum + candidate.servings, 0);

  return Math.max(0, slot.servings - takenByLeftovers);
}

export type LeftoversInput = {
  readonly slots: readonly PlannedSlot[];
  readonly dishById: ReadonlyMap<number, DishWithIngredients>;
  /** kcal per serving, `null` when not computable. */
  readonly kcalPerServing: ReadonlyMap<number, number | null>;
  readonly dailyKcalMin: number;
  readonly dailyKcalMax: number;
};

/** Total calories eaten on a date, given the current covering arrangement. */
function dayTotal(
  slots: readonly PlannedSlot[],
  date: string,
  kcalPerServing: ReadonlyMap<number, number | null>,
): number {
  return slots
    .filter((slot) => slot.date === date)
    .reduce((sum, slot) => {
      if (slot.dishId === null) return sum;
      const perServing = kcalPerServing.get(slot.dishId) ?? 0;
      return sum + perServing * consumedServings(slot, slots);
    }, 0);
}

function isEligibleSource(
  slot: PlannedSlot,
  dishById: ReadonlyMap<number, DishWithIngredients>,
): boolean {
  if (slot.dishId === null || slot.coveredBySlotKey !== null) return false;

  const dish = dishById.get(slot.dishId);
  if (dish === undefined) return false;

  // Only worth it for something that survives a night AND took real effort.
  return dish.batchFriendly && dish.cookTimeMin > LEFTOVER_MIN_COOK_MIN;
}

function findByKey(
  slots: readonly PlannedSlot[],
  key: string,
): PlannedSlot | undefined {
  return slots.find((slot) => slotKey(slot.date, slot.mealType) === key);
}

/** Whether `candidate` may be turned into leftovers of `source`. */
function isEligibleTarget(
  candidate: PlannedSlot,
  source: PlannedSlot,
  slots: readonly PlannedSlot[],
): boolean {
  if (candidate.mealType !== source.mealType) return false;
  if (candidate.isLocked || candidate.coveredBySlotKey !== null) return false;
  if (candidate.dishId === null) return false;

  // A slot already feeding someone else cannot itself become leftovers.
  const candidateKey = slotKey(candidate.date, candidate.mealType);
  if (slots.some((slot) => slot.coveredBySlotKey === candidateKey)) return false;

  const gap = diffInDays(source.date, candidate.date);
  return gap > 0 && gap <= LEFTOVER_MAX_DAYS_AHEAD;
}

/** Applies one covering, returning a NEW slot list. */
function cover(
  slots: readonly PlannedSlot[],
  source: PlannedSlot,
  target: PlannedSlot,
): readonly PlannedSlot[] {
  const sourceKey = slotKey(source.date, source.mealType);

  return slots.map((slot) => {
    if (slot.date === target.date && slot.mealType === target.mealType) {
      return { ...slot, dishId: source.dishId, coveredBySlotKey: sourceKey };
    }
    if (slot.date === source.date && slot.mealType === source.mealType) {
      // Cook extra. `consumedServings` keeps this out of the day's calories.
      return { ...slot, servings: slot.servings + target.servings };
    }
    return slot;
  });
}

/**
 * Marks slots as covered by leftovers, returning a NEW slot list.
 *
 * Two rules are enforced by re-reading the current arrangement on every step
 * rather than from a snapshot:
 *
 * - **No chains.** A slot that has itself become leftovers cannot be a source. A
 *   snapshot taken up front would still list it as eligible, which produced
 *   exactly that bug.
 * - **The calorie band still holds.** Covering replaces the target's dish with the
 *   source dish, changing that day's total, and hard constraint 3 does not stop
 *   applying because a feature is convenient. An assignment that would push either
 *   affected day out of range is skipped.
 */
export function applyLeftovers(input: LeftoversInput): readonly PlannedSlot[] {
  let slots: readonly PlannedSlot[] = input.slots;

  const orderedKeys = [...input.slots]
    .sort((a, b) => a.date.localeCompare(b.date))
    .map((slot) => slotKey(slot.date, slot.mealType));

  for (const sourceKey of orderedKeys) {
    // Keep covering from this source until nothing more is possible.
    for (;;) {
      const source = findByKey(slots, sourceKey);
      if (source === undefined || !isEligibleSource(source, input.dishById)) break;

      const alreadyCovered = slots.filter(
        (slot) => slot.coveredBySlotKey === sourceKey,
      ).length;
      if (alreadyCovered >= MAX_COVERED_SLOTS_PER_DISH) break;

      const current = slots;
      const target = current
        .filter((candidate) => isEligibleTarget(candidate, source, current))
        .sort((a, b) => a.date.localeCompare(b.date))
        .find((candidate) => {
          const proposed = cover(current, source, candidate);
          return (
            isDayWithinBand(
              dayTotal(proposed, source.date, input.kcalPerServing),
              input.dailyKcalMin,
              input.dailyKcalMax,
            ) &&
            isDayWithinBand(
              dayTotal(proposed, candidate.date, input.kcalPerServing),
              input.dailyKcalMin,
              input.dailyKcalMax,
            )
          );
        });

      if (target === undefined) break;
      slots = cover(current, source, target);
    }
  }

  return slots;
}
