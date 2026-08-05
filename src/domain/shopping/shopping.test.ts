import { describe, expect, it } from 'vitest';

import { makeCatalogue } from '../fixtures';
import type { Category, DishWithIngredients, Ingredient, PackSize } from '../types';
import { toBaseUnit } from '../units';
import { buildShoppingList, formatShoppingListAsText } from './index';
import type { ShoppingList, ShoppingSlot } from './types';

/**
 * SPEC §12 asks for the conservation law and for proof that leftovers do not get
 * bought twice. Both are here, plus the pack rounding that turns "1.2 litres" into
 * "2 × 900 ml" — the part a person actually reads in a shop.
 */

const CREATED_AT = '2026-08-01T00:00:00.000Z';

function makeIngredient(
  overrides: Partial<Ingredient> & Pick<Ingredient, 'id' | 'canonicalName'>,
): Ingredient {
  return {
    baseUnit: 'g',
    densityGPerMl: null,
    avgWeightG: null,
    kcalPer100: 100,
    category: 'other',
    isPantryStaple: false,
    shelfLifeDays: null,
    createdAt: CREATED_AT,
    ...overrides,
  };
}

function makeDish(
  id: number,
  name: string,
  lines: readonly {
    ingredient: Ingredient;
    amount: number;
    unit?: 'g' | 'kg' | 'ml' | 'l' | 'tbsp' | 'pcs';
    isOptional?: boolean;
  }[],
  baseServings = 2,
): DishWithIngredients {
  return {
    id,
    name,
    mealTypes: ['dinner'],
    baseServings,
    cookTimeMin: 30,
    prepAheadHours: null,
    batchFriendly: false,
    recipeUrl: null,
    imageUrl: null,
    notes: null,
    kcalOverride: null,
    isArchived: false,
    createdAt: CREATED_AT,
    ingredients: lines.map((line) => ({
      dishId: id,
      ingredientId: line.ingredient.id,
      amount: line.amount,
      unit: line.unit ?? 'g',
      isOptional: line.isOptional ?? false,
      note: null,
      ingredient: line.ingredient,
    })),
  };
}

function slot(
  key: string,
  dish: DishWithIngredients | null,
  servings = 2,
  isCovered = false,
  date = '2026-08-10',
): ShoppingSlot {
  return { key, date, servings, isCovered, dish };
}

function allLines(list: ShoppingList) {
  return [...list.buy, ...list.pantry].flatMap((group) => group.lines);
}

function findLine(list: ShoppingList, ingredientId: number) {
  return allLines(list).find((line) => line.ingredient.id === ingredientId);
}

const onion = makeIngredient({
  id: 1,
  canonicalName: 'цибуля ріпчаста',
  category: 'vegetables',
  avgWeightG: 100,
});
const carrot = makeIngredient({ id: 2, canonicalName: 'морква', category: 'vegetables' });
const milk = makeIngredient({
  id: 3,
  canonicalName: 'молоко',
  baseUnit: 'ml',
  densityGPerMl: 1.03,
  category: 'dairy',
});
const salt = makeIngredient({
  id: 4,
  canonicalName: 'сіль',
  category: 'spices',
  isPantryStaple: true,
});
/** Sold by weight, but measured in bunches — cannot be converted (SPEC §4). */
const dill = makeIngredient({
  id: 5,
  canonicalName: 'кріп свіжий',
  category: 'vegetables',
  shelfLifeDays: 3,
});

const MILK_PACK: PackSize = {
  id: 1,
  ingredientId: milk.id,
  sizeInBaseUnit: 900,
  label: '900 мл',
  isDefault: true,
};

describe('buildShoppingList — aggregation', () => {
  it('sums the same ingredient across dishes', () => {
    const first = makeDish(1, 'Суп', [{ ingredient: onion, amount: 100 }]);
    const second = makeDish(2, 'Рагу', [{ ingredient: onion, amount: 150 }]);

    const list = buildShoppingList({
      slots: [slot('a', first), slot('b', second)],
      packSizesByIngredientId: new Map(),
    });

    expect(findLine(list, onion.id)?.amount).toBe(250);
    expect(findLine(list, onion.id)?.usedBy).toHaveLength(2);
  });

  it('scales by servings relative to the dish base servings', () => {
    const dish = makeDish(1, 'Суп', [{ ingredient: carrot, amount: 200 }], 4);

    const list = buildShoppingList({
      slots: [slot('a', dish, 6)],
      packSizesByIngredientId: new Map(),
    });

    // 200 g for 4 servings, scaled to 6 → 300 g.
    expect(findLine(list, carrot.id)?.amount).toBe(300);
  });

  it('converts every unit to the base unit before summing', () => {
    const dish = makeDish(1, 'Суп', [
      { ingredient: carrot, amount: 1, unit: 'kg' },
      { ingredient: carrot, amount: 0, unit: 'g' },
    ]);
    // One line per ingredient in a real dish; build it explicitly instead.
    const single = makeDish(2, 'Друга', [{ ingredient: carrot, amount: 500, unit: 'g' }]);

    const list = buildShoppingList({
      slots: [slot('a', dish), slot('b', single)],
      packSizesByIngredientId: new Map(),
    });

    expect(findLine(list, carrot.id)?.amount).toBe(1500);
    expect(findLine(list, carrot.id)?.unit).toBe('g');
  });

  it('records which dishes need each line', () => {
    const soup = makeDish(1, 'Суп', [{ ingredient: onion, amount: 100 }]);
    const stew = makeDish(2, 'Рагу', [{ ingredient: onion, amount: 50 }]);

    const list = buildShoppingList({
      slots: [slot('a', soup, 2, false, '2026-08-10'), slot('b', stew, 2, false, '2026-08-12')],
      packSizesByIngredientId: new Map(),
    });

    const usage = findLine(list, onion.id)?.usedBy ?? [];
    expect(usage.map((entry) => entry.dishName).sort()).toEqual(['Рагу', 'Суп']);
    expect(usage.map((entry) => entry.date).sort()).toEqual(['2026-08-10', '2026-08-12']);
  });

  it('ignores empty slots', () => {
    const list = buildShoppingList({
      slots: [slot('a', null)],
      packSizesByIngredientId: new Map(),
    });

    expect(list.lineCount).toBe(0);
    expect(list.buy).toEqual([]);
  });
});

describe('buildShoppingList — leftovers add nothing', () => {
  it('excludes a covered slot entirely', () => {
    const dish = makeDish(1, 'Борщ', [{ ingredient: onion, amount: 100 }]);

    const withCover = buildShoppingList({
      // The source already cooks 4 servings; the covered slot must add nothing.
      slots: [slot('src', dish, 4), slot('leftover', dish, 2, true)],
      packSizesByIngredientId: new Map(),
    });

    const sourceOnly = buildShoppingList({
      slots: [slot('src', dish, 4)],
      packSizesByIngredientId: new Map(),
    });

    expect(findLine(withCover, onion.id)?.amount).toBe(
      findLine(sourceOnly, onion.id)?.amount,
    );
    expect(findLine(withCover, onion.id)?.usedBy).toHaveLength(1);
  });

  it('would double the amount if covering were ignored — the bug this prevents', () => {
    const dish = makeDish(1, 'Борщ', [{ ingredient: onion, amount: 100 }]);

    const correct = buildShoppingList({
      slots: [slot('src', dish, 4), slot('leftover', dish, 2, true)],
      packSizesByIngredientId: new Map(),
    });
    const naive = buildShoppingList({
      slots: [slot('src', dish, 4), slot('leftover', dish, 2, false)],
      packSizesByIngredientId: new Map(),
    });

    expect(findLine(correct, onion.id)?.amount).toBe(200);
    expect(findLine(naive, onion.id)?.amount).toBe(300);
  });
});

describe('buildShoppingList — conservation law', () => {
  it('aggregated totals equal the sum over dishes, on a generated catalogue', () => {
    const { dishes, packSizesByIngredientId } = makeCatalogue(7, { dishCount: 12 });

    const slots = dishes.map((dish, index) =>
      slot(`slot-${index}`, dish, index % 2 === 0 ? 2 : 3),
    );

    const list = buildShoppingList({ slots, packSizesByIngredientId });

    // Independent recomputation, keyed the same way the implementation keys it.
    const expected = new Map<string, number>();
    for (const entry of slots) {
      if (entry.dish === null) continue;
      const scale = entry.servings / entry.dish.baseServings;

      for (const line of entry.dish.ingredients) {
        if (line.isOptional) continue;
        const conversion = toBaseUnit(line.amount * scale, line.unit, line.ingredient);
        const key = `${line.ingredientId}|${conversion.unit}`;
        expected.set(key, (expected.get(key) ?? 0) + conversion.amount);
      }
    }

    const actual = new Map(
      allLines(list).map((line) => [`${line.ingredient.id}|${line.unit}`, line.amount]),
    );

    expect(actual.size).toBe(expected.size);
    for (const [key, amount] of expected) {
      // Rounded for display, so compare with a tolerance rather than exactly.
      expect(actual.get(key)).toBeCloseTo(amount, 1);
    }
  });

  it('keeps every non-optional ingredient of every cooked dish', () => {
    const { dishes, packSizesByIngredientId } = makeCatalogue(9, { dishCount: 8 });
    const slots = dishes.map((dish, index) => slot(`slot-${index}`, dish));

    const list = buildShoppingList({ slots, packSizesByIngredientId });

    const expectedIds = new Set(
      dishes.flatMap((dish) =>
        dish.ingredients.filter((line) => !line.isOptional).map((line) => line.ingredientId),
      ),
    );
    const actualIds = new Set(allLines(list).map((line) => line.ingredient.id));

    expect(actualIds).toEqual(expectedIds);
  });
});

describe('buildShoppingList — optional ingredients', () => {
  const dish = makeDish(1, 'Суп', [
    { ingredient: onion, amount: 100 },
    { ingredient: carrot, amount: 50, isOptional: true },
  ]);

  it('excludes them by default, matching the calorie calculation', () => {
    const list = buildShoppingList({
      slots: [slot('a', dish)],
      packSizesByIngredientId: new Map(),
    });

    expect(findLine(list, carrot.id)).toBeUndefined();
  });

  it('includes them when asked', () => {
    const list = buildShoppingList({
      slots: [slot('a', dish)],
      packSizesByIngredientId: new Map(),
      includeOptional: true,
    });

    expect(findLine(list, carrot.id)?.amount).toBe(50);
  });
});

describe('buildShoppingList — pack rounding', () => {
  it('rounds up to whole packs and reports the leftover', () => {
    const dish = makeDish(1, 'Каша', [{ ingredient: milk, amount: 1200, unit: 'ml' }]);

    const list = buildShoppingList({
      slots: [slot('a', dish)],
      packSizesByIngredientId: new Map([[milk.id, [MILK_PACK]]]),
    });

    const line = findLine(list, milk.id);
    expect(line?.amount).toBe(1200);
    expect(line?.packs).toEqual({
      count: 2,
      label: '900 мл',
      sizeInBaseUnit: 900,
      totalInBaseUnit: 1800,
      leftoverInBaseUnit: 600,
    });
  });

  it('needs no rounding when the amount matches a pack exactly', () => {
    const dish = makeDish(1, 'Каша', [{ ingredient: milk, amount: 900, unit: 'ml' }]);

    const list = buildShoppingList({
      slots: [slot('a', dish)],
      packSizesByIngredientId: new Map([[milk.id, [MILK_PACK]]]),
    });

    expect(findLine(list, milk.id)?.packs?.count).toBe(1);
    expect(findLine(list, milk.id)?.packs?.leftoverInBaseUnit).toBe(0);
  });

  it('shows a plain quantity when no pack size is recorded', () => {
    const dish = makeDish(1, 'Суп', [{ ingredient: onion, amount: 250 }]);

    const list = buildShoppingList({
      slots: [slot('a', dish)],
      packSizesByIngredientId: new Map(),
    });

    expect(findLine(list, onion.id)?.packs).toBeNull();
  });

  it('prefers the default pack over a smaller one', () => {
    const small: PackSize = { ...MILK_PACK, id: 2, sizeInBaseUnit: 200, label: '200 мл', isDefault: false };
    const dish = makeDish(1, 'Каша', [{ ingredient: milk, amount: 1000, unit: 'ml' }]);

    const list = buildShoppingList({
      slots: [slot('a', dish)],
      packSizesByIngredientId: new Map([[milk.id, [small, MILK_PACK]]]),
    });

    expect(findLine(list, milk.id)?.packs?.label).toBe('900 мл');
  });
});

describe('buildShoppingList — sections and grouping', () => {
  it('separates pantry staples from things to buy', () => {
    const dish = makeDish(1, 'Суп', [
      { ingredient: onion, amount: 100 },
      { ingredient: salt, amount: 5 },
    ]);

    const list = buildShoppingList({
      slots: [slot('a', dish)],
      packSizesByIngredientId: new Map(),
    });

    expect(list.buy.flatMap((group) => group.lines).map((line) => line.ingredient.id)).toEqual([
      onion.id,
    ]);
    expect(
      list.pantry.flatMap((group) => group.lines).map((line) => line.ingredient.id),
    ).toEqual([salt.id]);
  });

  it('orders categories by the store walk', () => {
    const dish = makeDish(1, 'Суп', [
      { ingredient: milk, amount: 100, unit: 'ml' },
      { ingredient: onion, amount: 100 },
    ]);

    const list = buildShoppingList({
      slots: [slot('a', dish)],
      packSizesByIngredientId: new Map(),
    });

    // vegetables precedes dairy in CATEGORIES.
    expect(list.buy.map((group) => group.category)).toEqual<Category[]>([
      'vegetables',
      'dairy',
    ]);
  });
});

describe('buildShoppingList — unconvertible amounts', () => {
  it('keeps pieces as a separate line rather than inventing a weight', () => {
    const dish = makeDish(1, 'Салат', [
      { ingredient: dill, amount: 1, unit: 'pcs' },
      { ingredient: onion, amount: 100 },
    ]);
    const second = makeDish(2, 'Суп', [{ ingredient: dill, amount: 20, unit: 'g' }]);

    const list = buildShoppingList({
      slots: [slot('a', dish), slot('b', second)],
      packSizesByIngredientId: new Map(),
    });

    const dillLines = allLines(list).filter((line) => line.ingredient.id === dill.id);
    expect(dillLines).toHaveLength(2);
    expect(dillLines.map((line) => line.unit).sort()).toEqual(['g', 'pcs']);
    expect(dillLines.find((line) => line.unit === 'pcs')?.packs).toBeNull();
  });

  it('surfaces an assumed density as a warning', () => {
    const sugar = makeIngredient({ id: 9, canonicalName: 'цукор', category: 'sweets' });
    const dish = makeDish(1, 'Компот', [{ ingredient: sugar, amount: 1, unit: 'l' }]);

    const list = buildShoppingList({
      slots: [slot('a', dish)],
      packSizesByIngredientId: new Map(),
    });

    expect(list.warnings.map((warning) => warning.code)).toContain('assumed_density');
  });
});

describe('formatShoppingListAsText', () => {
  it('renders sections, categories and pack counts', () => {
    const dish = makeDish(1, 'Каша', [
      { ingredient: milk, amount: 1200, unit: 'ml' },
      { ingredient: salt, amount: 5 },
    ]);

    const list = buildShoppingList({
      slots: [slot('a', dish)],
      packSizesByIngredientId: new Map([[milk.id, [MILK_PACK]]]),
    });

    const text = formatShoppingListAsText(list, {
      buyHeading: 'Купити:',
      pantryHeading: 'Перевірити вдома:',
      categoryLabel: (category) => (category === 'dairy' ? 'Молочне' : 'Спеції'),
      unitLabel: (unit) => (unit === 'ml' ? 'мл' : 'г'),
    });

    expect(text).toContain('Купити:');
    expect(text).toContain('Молочне:');
    expect(text).toContain('- молоко — 2 × 900 мл');
    expect(text).toContain('Перевірити вдома:');
    expect(text).toContain('- сіль — 5 г');
  });

  it('omits the pantry section when there is nothing to check', () => {
    const dish = makeDish(1, 'Суп', [{ ingredient: onion, amount: 100 }]);
    const list = buildShoppingList({
      slots: [slot('a', dish)],
      packSizesByIngredientId: new Map(),
    });

    const text = formatShoppingListAsText(list, {
      buyHeading: 'Купити:',
      pantryHeading: 'Перевірити вдома:',
      categoryLabel: () => 'Овочі',
      unitLabel: () => 'г',
    });

    expect(text).not.toContain('Перевірити вдома');
  });
});
