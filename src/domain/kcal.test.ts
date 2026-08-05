import { describe, expect, it } from 'vitest';

import { computeDishKcal, scaleKcalToServings, sumDayKcal } from './kcal';
import type {
  Dish,
  DishIngredientWithIngredient,
  DishWithIngredients,
  Ingredient,
  Unit,
} from './types';

/**
 * The rule under test is SPEC §3's invariant: an unknown `kcal_per_100` is
 * UNKNOWN, not zero. A silent zero would let the generator build a week that
 * only looks within budget.
 */

const CREATED_AT = '2026-08-04T12:00:00.000Z';

function makeIngredient(
  overrides: Partial<Ingredient> & Pick<Ingredient, 'id' | 'canonicalName'>,
): Ingredient {
  return {
    baseUnit: 'g',
    densityGPerMl: null,
    avgWeightG: null,
    kcalPer100: null,
    category: 'other',
    isPantryStaple: false,
    shelfLifeDays: null,
    createdAt: CREATED_AT,
    ...overrides,
  };
}

function makeLine(
  ingredient: Ingredient,
  amount: number,
  unit: Unit = 'g',
  isOptional = false,
): DishIngredientWithIngredient {
  return {
    dishId: 1,
    ingredientId: ingredient.id,
    amount,
    unit,
    isOptional,
    note: null,
    ingredient,
  };
}

function makeDish(
  ingredients: readonly DishIngredientWithIngredient[],
  overrides: Partial<Dish> = {},
): DishWithIngredients {
  return {
    id: 1,
    name: 'Тестова страва',
    mealTypes: ['dinner'],
    baseServings: 2,
    cookTimeMin: 30,
    prepAheadHours: null,
    batchFriendly: false,
    recipeUrl: null,
    imageUrl: null,
    notes: null,
    kcalOverride: null,
    isArchived: false,
    createdAt: CREATED_AT,
    ...overrides,
    ingredients,
  };
}

const rice = makeIngredient({
  id: 1,
  canonicalName: 'рис',
  kcalPer100: 344,
  category: 'grains',
});

const chicken = makeIngredient({
  id: 2,
  canonicalName: 'куряче філе',
  kcalPer100: 110,
  category: 'meat',
});

const milk = makeIngredient({
  id: 3,
  canonicalName: 'молоко',
  baseUnit: 'ml',
  densityGPerMl: 1.03,
  kcalPer100: 60,
  category: 'dairy',
});

const egg = makeIngredient({
  id: 4,
  canonicalName: 'яйце куряче',
  baseUnit: 'pcs',
  avgWeightG: 58,
  kcalPer100: 157,
  category: 'eggs',
});

/** No energy data recorded yet — the case the UI must surface. */
const unknownSpice = makeIngredient({
  id: 5,
  canonicalName: 'приправа хмелі-сунелі',
  category: 'spices',
  isPantryStaple: true,
});

/** Counted in pieces with no weight, so its energy is not computable. */
const dill = makeIngredient({
  id: 6,
  canonicalName: 'кріп свіжий',
  baseUnit: 'pcs',
  kcalPer100: 43,
  category: 'vegetables',
  shelfLifeDays: 3,
});

describe('computeDishKcal — override', () => {
  it('prefers kcalOverride over the ingredient sum', () => {
    const dish = makeDish([makeLine(rice, 1000)], { kcalOverride: 450 });
    const result = computeDishKcal(dish);

    expect(result.source).toBe('override');
    expect(result.perServing).toBe(450);
    expect(result.isComplete).toBe(true);
    expect(result.unknown).toEqual([]);
  });

  it('treats the override as per serving, not per dish', () => {
    const dish = makeDish([], { kcalOverride: 300, baseServings: 4 });
    const result = computeDishKcal(dish);

    expect(result.perServing).toBe(300);
    expect(result.total).toBe(1200);
  });
});

describe('computeDishKcal — computed', () => {
  it('divides the ingredient total by base servings', () => {
    const dish = makeDish([makeLine(rice, 200), makeLine(chicken, 400)], {
      baseServings: 2,
    });
    const result = computeDishKcal(dish);

    // 200 g rice = 688 kcal, 400 g chicken = 440 kcal -> 1128 total.
    expect(result.total).toBe(1128);
    expect(result.perServing).toBe(564);
    expect(result.source).toBe('computed');
    expect(result.isComplete).toBe(true);
  });

  it('converts units before applying kcal per 100', () => {
    const dish = makeDish([makeLine(milk, 500, 'ml')], { baseServings: 1 });
    expect(computeDishKcal(dish).perServing).toBe(300);
  });

  it('resolves pieces through average weight', () => {
    const dish = makeDish([makeLine(egg, 2, 'pcs')], { baseServings: 1 });
    // 2 * 58 g = 116 g at 157 kcal/100 g = 182 kcal.
    expect(computeDishKcal(dish).perServing).toBe(182);
  });

  it('guards against a zero base serving count', () => {
    const dish = makeDish([makeLine(rice, 100)], { baseServings: 0 });
    expect(computeDishKcal(dish).perServing).toBe(344);
  });

  it('propagates conversion warnings', () => {
    const noDensity = makeIngredient({
      id: 7,
      canonicalName: 'цукор',
      kcalPer100: 399,
      category: 'sweets',
    });
    const dish = makeDish([makeLine(noDensity, 1, 'cup')], { baseServings: 1 });
    const result = computeDishKcal(dish);

    expect(result.warnings.map((warning) => warning.code)).toContain('assumed_density');
  });
});

describe('computeDishKcal — unknown energy', () => {
  it('reports an unknown ingredient instead of counting it as zero', () => {
    const dish = makeDish([makeLine(rice, 100), makeLine(unknownSpice, 5)], {
      baseServings: 1,
    });
    const result = computeDishKcal(dish);

    expect(result.perServing).toBe(344);
    expect(result.isComplete).toBe(false);
    expect(result.unknown).toEqual([
      {
        ingredientId: unknownSpice.id,
        canonicalName: unknownSpice.canonicalName,
        reason: 'no_kcal_per_100',
      },
    ]);
  });

  it('flags an amount that cannot be converted onto an energy basis', () => {
    const dish = makeDish([makeLine(rice, 100), makeLine(dill, 1, 'pcs')], {
      baseServings: 1,
    });
    const result = computeDishKcal(dish);

    expect(result.unknown).toHaveLength(1);
    expect(result.unknown[0]?.reason).toBe('unconvertible_amount');
    expect(result.isComplete).toBe(false);
  });

  it('returns null rather than zero when nothing is computable', () => {
    const dish = makeDish([makeLine(unknownSpice, 5)], { baseServings: 2 });
    const result = computeDishKcal(dish);

    expect(result.perServing).toBeNull();
    expect(result.total).toBeNull();
    expect(result.source).toBe('unknown');
    expect(result.isComplete).toBe(false);
  });

  it('returns unknown for a dish with no ingredients and no override', () => {
    expect(computeDishKcal(makeDish([])).perServing).toBeNull();
  });
});

describe('computeDishKcal — optional ingredients', () => {
  const dish = makeDish(
    [makeLine(rice, 100), makeLine(chicken, 100, 'g', true)],
    { baseServings: 1 },
  );

  it('skips optional ingredients by default, matching the shopping list', () => {
    expect(computeDishKcal(dish).perServing).toBe(344);
  });

  it('counts optional ingredients when asked', () => {
    expect(computeDishKcal(dish, { includeOptional: true }).perServing).toBe(454);
  });
});

describe('scaleKcalToServings', () => {
  it('scales a known per-serving value', () => {
    const dish = makeDish([makeLine(rice, 200)], { baseServings: 2 });
    const kcal = computeDishKcal(dish);

    expect(kcal.perServing).toBe(344);
    expect(scaleKcalToServings(kcal, 3)).toBe(1032);
  });

  it('keeps unknown distinct from zero', () => {
    const kcal = computeDishKcal(makeDish([makeLine(unknownSpice, 5)]));
    expect(scaleKcalToServings(kcal, 4)).toBeNull();
  });
});

describe('sumDayKcal', () => {
  it('sums known slot values', () => {
    expect(sumDayKcal([400, 700, 650])).toEqual({
      total: 1750,
      isComplete: true,
      unknownSlots: 0,
    });
  });

  it('treats the total as a lower bound when a slot is unknown', () => {
    expect(sumDayKcal([400, null, 650])).toEqual({
      total: 1050,
      isComplete: false,
      unknownSlots: 1,
    });
  });

  it('handles an empty day', () => {
    expect(sumDayKcal([])).toEqual({ total: 0, isComplete: true, unknownSlots: 0 });
  });
});
