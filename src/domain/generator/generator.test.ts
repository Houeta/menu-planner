import { describe, expect, it } from 'vitest';

import { diffInDays, weekDates } from '../dates';
import { makeCatalogue } from '../fixtures';
import { computeDishKcal } from '../kcal';
import type { DishWithIngredients, GenerateParams, MealType } from '../types';
import { generateMenu } from './index';
import { consumedServings } from './leftovers';
import {
  LEFTOVER_MAX_DAYS_AHEAD,
  MAX_COVERED_SLOTS_PER_DISH,
  slotKey,
  type GenerateInput,
  type PlannedSlot,
} from './types';

/**
 * SPEC §12 names two tests as mandatory, and they are the reason this file exists:
 *
 * - A generated menu NEVER violates a hard constraint, over 200 seeds. This is the
 *   expensive failure: a week that looks perfectly fine while quietly serving the
 *   same dish three days running.
 * - A fixed seed always produces the same menu.
 *
 * The third block measures what SPEC §13 asks to be measured rather than claimed:
 * that ingredient overlap is materially better than the same generator with the
 * overlap weight switched off.
 */

const WEEK_START = '2026-08-10'; // a Monday
const PROPERTY_RUNS = 200;

function makeParams(overrides: Partial<GenerateParams> = {}): GenerateParams {
  return {
    weekStart: WEEK_START,
    slots: [
      { mealType: 'breakfast', enabled: true },
      { mealType: 'lunch', enabled: true },
      { mealType: 'dinner', enabled: true },
    ],
    dailyKcalMin: 1500,
    dailyKcalMax: 2800,
    servingsPerMeal: 2,
    minDaysBetweenRepeats: 7,
    weekdayMaxCookMin: 40,
    allowLeftovers: true,
    ...overrides,
  };
}

function makeInput(
  dishes: readonly DishWithIngredients[],
  seed: number,
  overrides: Partial<GenerateInput> = {},
): GenerateInput {
  return {
    params: makeParams(),
    dishes,
    ratings: [],
    lastUsedByDishId: new Map(),
    lockedSlots: [],
    seed,
    ...overrides,
  };
}

/**
 * Asserts every hard constraint from SPEC §5 on a finished menu.
 *
 * Written as a single helper so the property loop, the locked-slot tests and the
 * thin-catalogue tests all check the same thing — a constraint that is only
 * verified in one place tends to be violated in the others.
 */
function assertHardConstraints(
  result: ReturnType<typeof generateMenu>,
  dishes: readonly DishWithIngredients[],
  params: GenerateParams,
  context: string,
): void {
  const dishById = new Map(dishes.map((dish) => [dish.id, dish]));
  const kcal = new Map(dishes.map((dish) => [dish.id, computeDishKcal(dish).perServing]));
  const unfilledKeys = new Set(
    result.unfilled.map((slot) => slotKey(slot.date, slot.mealType)),
  );

  // Constraints 1 and 5: right meal type, never archived.
  for (const slot of result.slots) {
    if (slot.dishId === null) continue;
    const dish = dishById.get(slot.dishId);

    expect(dish, `${context}: unknown dish ${slot.dishId}`).toBeDefined();
    expect(dish?.isArchived, `${context}: archived dish used`).toBe(false);

    // A slot covered by leftovers inherits the source dish, which was already
    // validated against its own meal type — and that is the same meal type here.
    expect(
      dish?.mealTypes.includes(slot.mealType),
      `${context}: ${dish?.name} not served at ${slot.mealType}`,
    ).toBe(true);
  }

  // Constraint 2: repeat spacing, counting leftovers as a use of the dish.
  const usesByDish = new Map<number, string[]>();
  for (const slot of result.slots) {
    if (slot.dishId === null) continue;
    const dates = usesByDish.get(slot.dishId) ?? [];
    dates.push(slot.date);
    usesByDish.set(slot.dishId, dates);
  }

  for (const [dishId, dates] of usesByDish) {
    const sorted = [...dates].sort();
    for (let index = 1; index < sorted.length; index += 1) {
      const gap = diffInDays(sorted[index - 1]!, sorted[index]!);
      const source = result.slots.find(
        (slot) => slot.dishId === dishId && slot.date === sorted[index],
      );

      // Leftovers are the sanctioned exception: eating the same dish tomorrow is
      // the entire point, so spacing applies to cooking, not to eating.
      if (source?.coveredBySlotKey !== null) continue;

      expect(
        gap,
        `${context}: dish ${dishId} cooked again after ${gap} days`,
      ).toBeGreaterThanOrEqual(params.minDaysBetweenRepeats);
    }
  }

  // Constraint 3: calories inside the band, for every fully-filled day.
  for (const date of weekDates(params.weekStart)) {
    const daySlots = result.slots.filter((slot) => slot.date === date);
    const hasGap = daySlots.some(
      (slot) => slot.dishId === null || unfilledKeys.has(slotKey(slot.date, slot.mealType)),
    );
    if (hasGap) continue;

    const total = daySlots.reduce((sum, slot) => {
      const perServing = slot.dishId === null ? 0 : (kcal.get(slot.dishId) ?? 0);
      return sum + perServing * consumedServings(slot, result.slots);
    }, 0);

    expect(total, `${context}: ${date} below minimum`).toBeGreaterThanOrEqual(
      params.dailyKcalMin,
    );
    expect(total, `${context}: ${date} above maximum`).toBeLessThanOrEqual(
      params.dailyKcalMax,
    );
  }

  // Leftovers integrity: a covered slot points at a real, earlier, uncovered
  // source of the same meal type, within range, and no source covers too many.
  const byKey = new Map(result.slots.map((slot) => [slotKey(slot.date, slot.mealType), slot]));
  const coveredPerSource = new Map<string, number>();

  for (const slot of result.slots) {
    if (slot.coveredBySlotKey === null) continue;

    const source = byKey.get(slot.coveredBySlotKey);
    expect(source, `${context}: dangling coveredBySlotKey`).toBeDefined();
    if (source === undefined) continue;

    expect(source.coveredBySlotKey, `${context}: leftovers chained`).toBeNull();
    expect(source.mealType).toBe(slot.mealType);
    expect(slot.dishId).toBe(source.dishId);
    expect(slot.isLocked, `${context}: locked slot overwritten by leftovers`).toBe(false);

    const gap = diffInDays(source.date, slot.date);
    expect(gap).toBeGreaterThan(0);
    expect(gap).toBeLessThanOrEqual(LEFTOVER_MAX_DAYS_AHEAD);

    const count = (coveredPerSource.get(slot.coveredBySlotKey) ?? 0) + 1;
    coveredPerSource.set(slot.coveredBySlotKey, count);
    expect(count).toBeLessThanOrEqual(MAX_COVERED_SLOTS_PER_DISH);
  }

  // Every planned slot exists exactly once.
  expect(new Set(result.slots.map((slot) => slotKey(slot.date, slot.mealType))).size).toBe(
    result.slots.length,
  );
}

describe('generateMenu — hard constraints', () => {
  it(`never violates a hard constraint across ${PROPERTY_RUNS} seeds`, () => {
    const { dishes } = makeCatalogue(1);
    const params = makeParams();

    for (let seed = 0; seed < PROPERTY_RUNS; seed += 1) {
      const result = generateMenu(makeInput(dishes, seed));
      assertHardConstraints(result, dishes, params, `seed ${seed}`);
    }
  });

  it('holds across different catalogues too', () => {
    for (let catalogueSeed = 1; catalogueSeed <= 10; catalogueSeed += 1) {
      const { dishes } = makeCatalogue(catalogueSeed * 977);
      for (let seed = 0; seed < 5; seed += 1) {
        const result = generateMenu(makeInput(dishes, seed));
        assertHardConstraints(
          result,
          dishes,
          makeParams(),
          `catalogue ${catalogueSeed} / seed ${seed}`,
        );
      }
    }
  });

  it('fills the whole week on a healthy catalogue', () => {
    const { dishes } = makeCatalogue(42);
    const result = generateMenu(makeInput(dishes, 7));

    expect(result.unfilled).toEqual([]);
    expect(result.slots).toHaveLength(21);
  });

  it('never uses an archived dish', () => {
    const { dishes } = makeCatalogue(3);
    const archived = dishes.map((dish, index) =>
      index % 2 === 0 ? { ...dish, isArchived: true } : dish,
    );

    for (let seed = 0; seed < 20; seed += 1) {
      const result = generateMenu(makeInput(archived, seed));
      const usedIds = new Set(
        result.slots.flatMap((slot) => (slot.dishId === null ? [] : [slot.dishId])),
      );
      for (const id of usedIds) {
        expect(archived.find((dish) => dish.id === id)?.isArchived).toBe(false);
      }
    }
  });

  it('respects history from previous weeks', () => {
    const { dishes } = makeCatalogue(5);
    // Everything was eaten yesterday, so nothing may be repeated this week.
    const lastUsedByDishId = new Map(dishes.map((dish) => [dish.id, '2026-08-09']));

    const result = generateMenu(
      makeInput(dishes, 11, {
        lastUsedByDishId,
        params: makeParams({ minDaysBetweenRepeats: 10 }),
      }),
    );

    expect(result.slots.every((slot) => slot.dishId === null)).toBe(true);
    expect(result.unfilled).toHaveLength(21);
  });
});

describe('generateMenu — reporting instead of cheating', () => {
  it('reports unfilled slots rather than repeating a dish', () => {
    // Two dishes cannot fill seven days at ten days between repeats.
    const { dishes } = makeCatalogue(9, { dishCount: 2, allMealTypes: true });
    const result = generateMenu(
      makeInput(dishes, 1, { params: makeParams({ minDaysBetweenRepeats: 10 }) }),
    );

    expect(result.unfilled.length).toBeGreaterThan(0);
    assertHardConstraints(result, dishes, makeParams({ minDaysBetweenRepeats: 10 }), 'thin');
  });

  it('reports dishes skipped for having no computable calories', () => {
    const { dishes } = makeCatalogue(13);
    const blinded = dishes.map((dish, index) =>
      index === 0
        ? {
            ...dish,
            ingredients: dish.ingredients.map((line) => ({
              ...line,
              ingredient: { ...line.ingredient, kcalPer100: null },
            })),
          }
        : dish,
    );

    const result = generateMenu(makeInput(blinded, 2));

    expect(result.stats.skippedUncomputableDishes).toContain(blinded[0]!.id);
    expect(result.slots.some((slot) => slot.dishId === blinded[0]!.id)).toBe(false);
  });

  it('returns an empty week for an empty catalogue without throwing', () => {
    const result = generateMenu(makeInput([], 1));

    expect(result.slots).toHaveLength(21);
    expect(result.slots.every((slot) => slot.dishId === null)).toBe(true);
    expect(result.unfilled).toHaveLength(21);
  });
});

describe('generateMenu — determinism', () => {
  it('produces an identical menu for the same seed', () => {
    const { dishes } = makeCatalogue(21);

    const first = generateMenu(makeInput(dishes, 12345));
    const second = generateMenu(makeInput(dishes, 12345));

    expect(first.slots).toEqual(second.slots);
    expect(first.stats.distinctIngredients).toBe(second.stats.distinctIngredients);
  });

  it('produces different menus for different seeds', () => {
    const { dishes } = makeCatalogue(21);

    const menus = [1, 2, 3, 4, 5].map((seed) =>
      generateMenu(makeInput(dishes, seed))
        .slots.map((slot) => slot.dishId)
        .join(','),
    );

    // Variety is the reason for the weighted random pick; identical weeks would
    // mean the jitter and the draw are doing nothing.
    expect(new Set(menus).size).toBeGreaterThan(1);
  });
});

describe('generateMenu — locked slots', () => {
  it('leaves a locked slot exactly as given', () => {
    const { dishes } = makeCatalogue(31);
    const locked: PlannedSlot = {
      date: '2026-08-12',
      mealType: 'dinner',
      dishId: dishes.find((dish) => dish.mealTypes.includes('dinner'))!.id,
      servings: 2,
      coveredBySlotKey: null,
      isLocked: true,
    };

    for (let seed = 0; seed < 25; seed += 1) {
      const result = generateMenu(makeInput(dishes, seed, { lockedSlots: [locked] }));
      const found = result.slots.find(
        (slot) => slot.date === locked.date && slot.mealType === locked.mealType,
      );

      expect(found?.dishId).toBe(locked.dishId);
      expect(found?.isLocked).toBe(true);
      assertHardConstraints(result, dishes, makeParams(), `locked seed ${seed}`);
    }
  });

  it('does not schedule the locked dish again within the repeat window', () => {
    const { dishes } = makeCatalogue(33);
    const dinnerDish = dishes.find((dish) => dish.mealTypes.includes('dinner'))!;
    const locked: PlannedSlot = {
      date: '2026-08-14',
      mealType: 'dinner',
      dishId: dinnerDish.id,
      servings: 2,
      coveredBySlotKey: null,
      isLocked: true,
    };

    const result = generateMenu(makeInput(dishes, 4, { lockedSlots: [locked] }));
    const cooked = result.slots.filter(
      (slot) => slot.dishId === dinnerDish.id && slot.coveredBySlotKey === null,
    );

    expect(cooked).toHaveLength(1);
  });
});

describe('generateMenu — leftovers pass', () => {
  it('only ever covers with a slow, batch-friendly dish', () => {
    const { dishes } = makeCatalogue(51);
    const dishById = new Map(dishes.map((dish) => [dish.id, dish]));

    for (let seed = 0; seed < 40; seed += 1) {
      const result = generateMenu(makeInput(dishes, seed));

      for (const slot of result.slots) {
        if (slot.coveredBySlotKey === null || slot.dishId === null) continue;
        const dish = dishById.get(slot.dishId)!;

        expect(dish.batchFriendly).toBe(true);
        expect(dish.cookTimeMin).toBeGreaterThan(45);
      }
    }
  });

  it('increases the source servings by what the leftovers take', () => {
    const { dishes } = makeCatalogue(55);

    for (let seed = 0; seed < 40; seed += 1) {
      const result = generateMenu(makeInput(dishes, seed));
      const byKey = new Map(
        result.slots.map((slot) => [slotKey(slot.date, slot.mealType), slot]),
      );

      for (const [key, source] of byKey) {
        const covered = result.slots.filter((slot) => slot.coveredBySlotKey === key);
        if (covered.length === 0) continue;

        const taken = covered.reduce((sum, slot) => sum + slot.servings, 0);
        expect(source.servings).toBe(2 + taken);
        // What is eaten at the source is unchanged by cooking extra.
        expect(consumedServings(source, result.slots)).toBe(2);
      }
    }
  });

  it('produces no leftovers when they are disabled', () => {
    const { dishes } = makeCatalogue(57);
    const result = generateMenu(
      makeInput(dishes, 3, { params: makeParams({ allowLeftovers: false }) }),
    );

    expect(result.slots.every((slot) => slot.coveredBySlotKey === null)).toBe(true);
    expect(result.stats.coveredSlots).toBe(0);
  });

  it('covers at least some slots over many seeds', () => {
    const { dishes } = makeCatalogue(59);
    const totalCovered = Array.from({ length: 40 }, (_, seed) =>
      generateMenu(makeInput(dishes, seed)).stats.coveredSlots,
    ).reduce((sum, count) => sum + count, 0);

    // If this were zero the pass would be dead code — SPEC §5 calls it the single
    // biggest real-world saving in the app.
    expect(totalCovered).toBeGreaterThan(0);
  });
});

describe('generateMenu — ingredient overlap beats a no-overlap baseline', () => {
  /**
   * SPEC §13 requires the comparison to be made and the numbers recorded, not
   * asserted by assumption. The baseline is the same generator with W_OVERLAP at
   * zero, so the only difference is the component under test.
   */
  it('reuses more ingredients than the same generator with overlap disabled', () => {
    /**
     * A wide ingredient pool on purpose. The fixture builder biases picks toward
     * the front of the pool so dishes share ingredients at all, which with a small
     * pool leaves the overlap weight almost nothing to improve — the measured gain
     * was 0.005, thin enough that the test would flake on any retuning. With 100
     * ingredients the generator has real freedom, and the effect matches what the
     * seed catalogue shows.
     */
    const { dishes } = makeCatalogue(101, { ingredientCount: 100, dishCount: 32 });
    const seeds = Array.from({ length: 40 }, (_, index) => index * 31 + 7);

    const measure = (overlapWeight: number): { overlap: number; distinct: number } => {
      const runs = seeds.map((seed) =>
        generateMenu(
          makeInput(dishes, seed, {
            params: makeParams({ weights: { overlap: overlapWeight } }),
          }),
        ),
      );

      const complete = runs.filter((run) => run.unfilled.length === 0);
      expect(complete.length).toBeGreaterThan(0);

      return {
        overlap:
          complete.reduce((sum, run) => sum + run.stats.overlapRatio, 0) / complete.length,
        distinct:
          complete.reduce((sum, run) => sum + run.stats.distinctIngredients, 0) /
          complete.length,
      };
    };

    const baseline = measure(0);
    const tuned = measure(0.8);

    // Recorded in the M2 pull request.
    console.warn(
      `[overlap] baseline W_OVERLAP=0: reuse=${baseline.overlap.toFixed(3)}, ` +
        `distinct=${baseline.distinct.toFixed(1)} | ` +
        `tuned W_OVERLAP=0.8: reuse=${tuned.overlap.toFixed(3)}, ` +
        `distinct=${tuned.distinct.toFixed(1)}`,
    );

    expect(tuned.overlap).toBeGreaterThan(baseline.overlap);

    // A shorter shopping list is the outcome that actually matters, so assert a
    // material reduction rather than merely "not worse".
    const reduction = 1 - tuned.distinct / baseline.distinct;
    expect(reduction).toBeGreaterThan(0.05);
  });
});

describe('generateMenu — parameters', () => {
  it('plans only the enabled meal types', () => {
    const { dishes } = makeCatalogue(71);
    const result = generateMenu(
      makeInput(dishes, 1, {
        params: makeParams({
          slots: [
            { mealType: 'breakfast', enabled: false },
            { mealType: 'lunch', enabled: true },
            { mealType: 'dinner', enabled: true },
          ],
        }),
      }),
    );

    expect(result.slots).toHaveLength(14);
    const mealTypes = new Set<MealType>(result.slots.map((slot) => slot.mealType));
    expect([...mealTypes].sort()).toEqual(['dinner', 'lunch']);
  });

  it('scales servings per meal', () => {
    const { dishes } = makeCatalogue(73);
    const result = generateMenu(
      makeInput(dishes, 1, { params: makeParams({ servingsPerMeal: 4 }) }),
    );

    const uncovered = result.slots.filter(
      (slot) => slot.dishId !== null && slot.coveredBySlotKey === null,
    );
    expect(uncovered.every((slot) => slot.servings >= 4)).toBe(true);
  });

  it('reports per-day calories', () => {
    const { dishes } = makeCatalogue(75);
    const result = generateMenu(makeInput(dishes, 1));

    expect(result.stats.kcalByDate.size).toBe(7);
    for (const total of result.stats.kcalByDate.values()) {
      expect(total).toBeGreaterThan(0);
    }
  });
});
