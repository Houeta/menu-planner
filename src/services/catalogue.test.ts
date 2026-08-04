import { rmSync } from 'node:fs';
import { join } from 'node:path';

import { migrate } from 'drizzle-orm/libsql/migrator';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { closeDb, getDb } from '@/db/client';
import {
  dishIngredients,
  dishes,
  ingredientAliases,
  ingredients,
  menuApprovals,
  menuSlots,
  menus,
  packSizes,
  ratings,
  shoppingChecks,
  users,
} from '@/db/schema';
import { resetEnvCache } from '@/lib/env';
import { createDishSchema, type CreateDishInput } from '@/schemas/dish';
import { createIngredientSchema, type CreateIngredientInput } from '@/schemas/ingredient';
import {
  DuplicateAliasError,
  DuplicateDishError,
  DuplicateDishIngredientError,
  DuplicateIngredientError,
  IncompatibleMergeError,
  IngredientInUseError,
  InvalidInputError,
  SimilarIngredientExistsError,
  UnknownIngredientsError,
} from './errors';
import {
  createDish,
  getDishById,
  listDishes,
  setDishArchived,
  updateDish,
} from './dishes';
import {
  addIngredientAlias,
  createIngredient,
  deleteIngredient,
  listIngredients,
  lookupIngredientByName,
  mergeIngredients,
  resolveIngredientNames,
  searchIngredients,
} from './ingredients';
import { normalizedAverageRating, rateDishById } from './ratings';
import { ensureUser } from './users';

/**
 * Integration tests for the catalogue services.
 *
 * These run against a real in-memory SQLite database rather than mocks, because
 * the behaviour worth protecting lives in the SQL: whether a merge violates the
 * `dish_ingredients` composite primary key, whether a failed dish creation leaves
 * a half-written row behind, whether a cascade fires. A mocked database would
 * assert the mock.
 */

const MIGRATIONS_FOLDER = 'src/db/migrations';

/**
 * A real file, deliberately NOT `:memory:`.
 *
 * `@libsql/client` opens a separate connection for `transaction()`, and an
 * in-memory SQLite database belongs to a single connection — so the first
 * service call that opens a transaction lands in a brand-new empty database and
 * every later query reports "no such table". A file is shared across
 * connections, which is also how production runs.
 *
 * Named per process so parallel vitest workers cannot collide. `data/` is
 * gitignored.
 */
const TEST_DB_PATH = join(process.cwd(), 'data', `test-catalogue-${process.pid}.db`);

function removeTestDatabase(): void {
  for (const suffix of ['', '-journal', '-wal', '-shm']) {
    rmSync(`${TEST_DB_PATH}${suffix}`, { force: true });
  }
}

beforeAll(async () => {
  removeTestDatabase();

  // Point at the throwaway database BEFORE anything connects.
  process.env.DATABASE_URL = `file:${TEST_DB_PATH}`;
  resetEnvCache();
  closeDb();

  const db = await getDb();
  await migrate(db, { migrationsFolder: MIGRATIONS_FOLDER });
});

afterAll(() => {
  closeDb();
  removeTestDatabase();
});

beforeEach(async () => {
  const db = await getDb();
  // Children first: the connection has foreign keys enabled.
  for (const table of [
    ratings,
    menuApprovals,
    shoppingChecks,
    menuSlots,
    menus,
    dishIngredients,
    dishes,
    ingredientAliases,
    packSizes,
    ingredients,
    users,
  ]) {
    await db.delete(table);
  }
});

// --- Fixtures --------------------------------------------------------------

function ingredientInput(
  canonicalName: string,
  overrides: Partial<CreateIngredientInput> = {},
): CreateIngredientInput {
  return createIngredientSchema.parse({
    canonicalName,
    baseUnit: 'g',
    category: 'other',
    // Fixtures intentionally use similar names; the similarity guard is tested
    // explicitly rather than tripped over by every other test.
    confirmNew: true,
    ...overrides,
  });
}

function dishInput(
  name: string,
  lines: readonly { name: string; amount: number; unit?: 'g' | 'ml' | 'pcs' }[],
  overrides: Partial<CreateDishInput> = {},
): CreateDishInput {
  return createDishSchema.parse({
    name,
    mealTypes: ['dinner'],
    baseServings: 2,
    cookTimeMin: 30,
    ingredients: lines.map((line) => ({
      name: line.name,
      amount: line.amount,
      unit: line.unit ?? 'g',
    })),
    ...overrides,
  });
}

// --- Ingredient creation ---------------------------------------------------

describe('createIngredient', () => {
  it('stores aliases and pack sizes', async () => {
    const created = await createIngredient(
      ingredientInput('цибуля ріпчаста', {
        category: 'vegetables',
        kcalPer100: 41,
        avgWeightG: 110,
        aliases: ['лук', 'цибуля'],
        packSizes: [{ sizeInBaseUnit: 1000, label: '1 кг', isDefault: true }],
      }),
    );

    expect(created.canonicalName).toBe('цибуля ріпчаста');
    expect([...created.aliases].sort()).toEqual(['лук', 'цибуля']);
    expect(created.packSizes).toHaveLength(1);
    expect(created.packSizes[0]?.isDefault).toBe(true);
  });

  it('refuses a name that already exists, ignoring case and spacing', async () => {
    await createIngredient(ingredientInput('цибуля ріпчаста'));

    await expect(createIngredient(ingredientInput('  Цибуля   Ріпчаста '))).rejects.toThrow(
      DuplicateIngredientError,
    );
  });

  it('refuses a name that already exists as another ingredient alias', async () => {
    await createIngredient(ingredientInput('цибуля ріпчаста', { aliases: ['лук'] }));

    await expect(createIngredient(ingredientInput('лук'))).rejects.toThrow(
      DuplicateIngredientError,
    );
  });

  it('refuses an alias owned by another ingredient', async () => {
    await createIngredient(ingredientInput('цибуля ріпчаста', { aliases: ['лук'] }));

    await expect(
      createIngredient(ingredientInput('цибуля порей', { aliases: ['лук'] })),
    ).rejects.toThrow(DuplicateAliasError);
  });

  it('refuses a similar name without confirmNew, and accepts it with', async () => {
    await createIngredient(ingredientInput('помідори свіжі', { category: 'vegetables' }));

    const withoutConfirmation = createIngredientSchema.parse({
      canonicalName: 'помідори консервовані',
      baseUnit: 'g',
      category: 'canned',
    });
    await expect(createIngredient(withoutConfirmation)).rejects.toThrow(
      SimilarIngredientExistsError,
    );

    const confirmed = await createIngredient(
      ingredientInput('помідори консервовані', { category: 'canned' }),
    );
    expect(confirmed.canonicalName).toBe('помідори консервовані');
  });

  it('reports the suggestions that caused the refusal', async () => {
    await createIngredient(ingredientInput('помідори свіжі'));

    try {
      await createIngredient(
        createIngredientSchema.parse({
          canonicalName: 'помідори консервовані',
          baseUnit: 'g',
          category: 'canned',
        }),
      );
      expect.unreachable('should have refused');
    } catch (error) {
      expect(error).toBeInstanceOf(SimilarIngredientExistsError);
      const payload = (error as SimilarIngredientExistsError).toPayload();
      expect(payload.error).toBe('similar_ingredient_exists');
      expect(payload.suggestions).toEqual([
        expect.objectContaining({ name: 'помідори свіжі' }),
      ]);
    }
  });

  it('rejects a payload whose own aliases collide after normalisation', async () => {
    await expect(
      createIngredient(ingredientInput('говʼядина', { aliases: ['говядина'] })),
    ).rejects.toThrow(InvalidInputError);
  });

  it('leaves nothing behind when creation is refused', async () => {
    await createIngredient(ingredientInput('цибуля ріпчаста', { aliases: ['лук'] }));

    await expect(
      createIngredient(ingredientInput('цибуля порей', { aliases: ['лук', 'порей'] })),
    ).rejects.toThrow(DuplicateAliasError);

    const all = await listIngredients();
    expect(all.map((item) => item.canonicalName)).toEqual(['цибуля ріпчаста']);
  });
});

// --- Aliases ---------------------------------------------------------------

describe('addIngredientAlias', () => {
  it('makes a synonym resolvable', async () => {
    const created = await createIngredient(ingredientInput('помідори свіжі'));
    await addIngredientAlias(created.id, 'томати');

    const { resolved } = await resolveIngredientNames(['томати']);
    expect(resolved[0]?.canonicalName).toBe('помідори свіжі');
    expect(resolved[0]?.confidence).toBe(1);
  });

  it('is idempotent for the ingredient that already owns it', async () => {
    const created = await createIngredient(ingredientInput('помідори свіжі', { aliases: ['томати'] }));
    const after = await addIngredientAlias(created.id, 'томати');
    expect(after.aliases).toEqual(['томати']);
  });

  it('refuses an alias owned by a different ingredient', async () => {
    await createIngredient(ingredientInput('помідори свіжі', { aliases: ['томати'] }));
    const other = await createIngredient(ingredientInput('морква'));

    await expect(addIngredientAlias(other.id, 'томати')).rejects.toThrow(DuplicateAliasError);
  });
});

// --- Resolution and search -------------------------------------------------

describe('resolveIngredientNames', () => {
  beforeEach(async () => {
    await createIngredient(
      ingredientInput('цибуля ріпчаста', { aliases: ['лук', 'цибуля'] }),
    );
    await createIngredient(ingredientInput('помідори свіжі', { aliases: ['томати'] }));
    await createIngredient(ingredientInput('морква'));
  });

  it('resolves canonical names and aliases at full confidence', async () => {
    const { resolved, unresolved } = await resolveIngredientNames([
      'морква',
      'лук',
      'ТОМАТИ',
    ]);

    expect(unresolved).toEqual([]);
    expect(resolved.map((entry) => entry.canonicalName)).toEqual([
      'морква',
      'цибуля ріпчаста',
      'помідори свіжі',
    ]);
  });

  it('returns suggestions instead of guessing on a merely plausible name', async () => {
    const { resolved, unresolved } = await resolveIngredientNames(['помідор']);

    expect(resolved).toEqual([]);
    expect(unresolved[0]?.input).toBe('помідор');
    expect(unresolved[0]?.suggestions.map((s) => s.name)).toContain('помідори свіжі');
  });

  it('returns an empty suggestion list for something unrelated', async () => {
    const { unresolved } = await resolveIngredientNames(['квіноа']);
    expect(unresolved[0]?.suggestions).toEqual([]);
  });
});

describe('searchIngredients', () => {
  it('finds an ingredient through its alias and says which name matched', async () => {
    await createIngredient(ingredientInput('цибуля ріпчаста', { aliases: ['лук'] }));

    const hits = await searchIngredients({ query: 'лук', limit: 10 });
    expect(hits[0]?.ingredient.canonicalName).toBe('цибуля ріпчаста');
    expect(hits[0]?.matchedOn).toBe('alias');
    expect(hits[0]?.matchedText).toBe('лук');
  });

  it('lists the catalogue when the query is empty', async () => {
    await createIngredient(ingredientInput('морква'));
    await createIngredient(ingredientInput('картопля'));

    const hits = await searchIngredients({ query: '', limit: 10 });
    expect(hits).toHaveLength(2);
  });
});

describe('lookupIngredientByName', () => {
  it('returns suggestions rather than nothing when it misses', async () => {
    await createIngredient(ingredientInput('помідори свіжі'));

    const result = await lookupIngredientByName('помідор');
    expect(result.found).toBe(false);
    if (!result.found) {
      expect(result.suggestions.map((s) => s.name)).toEqual(['помідори свіжі']);
    }
  });
});

// --- Dish creation ---------------------------------------------------------

describe('createDish', () => {
  beforeEach(async () => {
    await createIngredient(
      ingredientInput('цибуля ріпчаста', {
        category: 'vegetables',
        kcalPer100: 41,
        aliases: ['лук'],
      }),
    );
    await createIngredient(
      ingredientInput('морква', { category: 'vegetables', kcalPer100: 35 }),
    );
  });

  it('resolves ingredient names written as aliases', async () => {
    const created = await createDish(
      dishInput('Печені овочі', [
        { name: 'лук', amount: 100 },
        { name: 'морква', amount: 200 },
      ]),
    );

    expect(created.dish.ingredients).toHaveLength(2);
    expect(
      created.dish.ingredients.map((line) => line.ingredient.canonicalName).sort(),
    ).toEqual(['морква', 'цибуля ріпчаста']);
  });

  it('computes calories from the ingredients', async () => {
    const created = await createDish(
      dishInput('Печені овочі', [{ name: 'морква', amount: 200 }], { baseServings: 2 }),
    );

    // 200 g at 35 kcal/100 g = 70 kcal, over two servings.
    expect(created.kcal.perServing).toBe(35);
    expect(created.kcal.isComplete).toBe(true);
  });

  it('refuses an unknown ingredient and offers suggestions', async () => {
    try {
      await createDish(
        dishInput('Салат', [
          { name: 'морква', amount: 100 },
          { name: 'цибул', amount: 50 },
        ]),
      );
      expect.unreachable('should have refused');
    } catch (error) {
      expect(error).toBeInstanceOf(UnknownIngredientsError);
      const payload = (error as UnknownIngredientsError).toPayload();
      expect(payload.error).toBe('unknown_ingredients');
      expect(payload.hint).toContain('add_ingredient_alias');
      expect((error as UnknownIngredientsError).unresolved[0]?.input).toBe('цибул');
    }
  });

  it('writes nothing when one ingredient fails to resolve', async () => {
    await expect(
      createDish(
        dishInput('Салат', [
          { name: 'морква', amount: 100 },
          { name: 'квіноа', amount: 50 },
        ]),
      ),
    ).rejects.toThrow(UnknownIngredientsError);

    expect(await listDishes()).toEqual([]);
  });

  it('refuses two lines that resolve to the same ingredient', async () => {
    // Would otherwise violate PRIMARY KEY (dish_id, ingredient_id).
    await expect(
      createDish(
        dishInput('Салат', [
          { name: 'цибуля ріпчаста', amount: 100 },
          { name: 'лук', amount: 50 },
        ]),
      ),
    ).rejects.toThrow(DuplicateDishIngredientError);
  });

  it('refuses a duplicate dish name regardless of capitalisation', async () => {
    await createDish(dishInput('Печені овочі', [{ name: 'морква', amount: 100 }]));

    await expect(
      createDish(dishInput('  печені   ОВОЧІ ', [{ name: 'морква', amount: 100 }])),
    ).rejects.toThrow(DuplicateDishError);
  });
});

describe('updateDish', () => {
  it('replaces the ingredient list wholesale', async () => {
    await createIngredient(ingredientInput('морква', { kcalPer100: 35 }));
    await createIngredient(ingredientInput('картопля', { kcalPer100: 76 }));

    const created = await createDish(
      dishInput('Гарнір', [{ name: 'морква', amount: 100 }]),
    );

    const updated = await updateDish({
      id: created.dish.id,
      ingredients: [{ name: 'картопля', amount: 300, unit: 'g', isOptional: false, note: null }],
    });

    expect(updated.dish.ingredients).toHaveLength(1);
    expect(updated.dish.ingredients[0]?.ingredient.canonicalName).toBe('картопля');
  });

  it('leaves the dish untouched when a new ingredient fails to resolve', async () => {
    await createIngredient(ingredientInput('морква'));
    const created = await createDish(
      dishInput('Гарнір', [{ name: 'морква', amount: 100 }]),
    );

    await expect(
      updateDish({
        id: created.dish.id,
        name: 'Інша назва',
        ingredients: [{ name: 'квіноа', amount: 100, unit: 'g', isOptional: false, note: null }],
      }),
    ).rejects.toThrow(UnknownIngredientsError);

    const after = await getDishById(created.dish.id);
    expect(after?.dish.name).toBe('Гарнір');
    expect(after?.dish.ingredients).toHaveLength(1);
  });
});

describe('archiving', () => {
  it('hides a dish from the default list but keeps it retrievable', async () => {
    await createIngredient(ingredientInput('морква'));
    const created = await createDish(
      dishInput('Гарнір', [{ name: 'морква', amount: 100 }]),
    );

    await setDishArchived(created.dish.id, true);

    expect(await listDishes({ includeArchived: false })).toEqual([]);
    expect(await listDishes({ includeArchived: true })).toHaveLength(1);
    expect((await getDishById(created.dish.id))?.dish.isArchived).toBe(true);
  });
});

// --- Deletion --------------------------------------------------------------

describe('deleteIngredient', () => {
  it('refuses while a dish uses it, and names the dishes', async () => {
    await createIngredient(ingredientInput('морква'));
    await createDish(dishInput('Гарнір', [{ name: 'морква', amount: 100 }]));

    const [carrot] = await listIngredients();
    try {
      await deleteIngredient(carrot!.id);
      expect.unreachable('should have refused');
    } catch (error) {
      expect(error).toBeInstanceOf(IngredientInUseError);
      expect((error as IngredientInUseError).dishNames).toEqual(['Гарнір']);
    }
  });

  it('deletes an unused ingredient along with its aliases', async () => {
    const created = await createIngredient(
      ingredientInput('морква', { aliases: ['морковка'] }),
    );

    await deleteIngredient(created.id);

    expect(await listIngredients()).toEqual([]);
    // Cascade removed the alias, so the name is free again.
    const reused = await createIngredient(ingredientInput('морковка'));
    expect(reused.canonicalName).toBe('морковка');
  });
});

// --- Merge -----------------------------------------------------------------

describe('mergeIngredients', () => {
  it('moves recipe lines and keeps the old name as an alias', async () => {
    const from = await createIngredient(
      ingredientInput('цибуля жовта', { aliases: ['жовта цибуля'] }),
    );
    const into = await createIngredient(ingredientInput('цибуля ріпчаста'));
    await createDish(dishInput('Суп', [{ name: 'цибуля жовта', amount: 120 }]));

    const merged = await mergeIngredients(from.id, into.id);

    expect(merged.canonicalName).toBe('цибуля ріпчаста');
    expect([...merged.aliases].sort()).toEqual(['жовта цибуля', 'цибуля жовта']);
    expect(await listIngredients()).toHaveLength(1);

    const [dish] = await listDishes();
    const detail = await getDishById(dish!.dish.id);
    expect(detail?.dish.ingredients).toHaveLength(1);
    expect(detail?.dish.ingredients[0]?.ingredient.canonicalName).toBe('цибуля ріпчаста');
    expect(detail?.dish.ingredients[0]?.amount).toBe(120);
  });

  it('sums amounts when one dish already lists both ingredients', async () => {
    // The composite primary key makes a naive UPDATE fail here.
    const from = await createIngredient(ingredientInput('цибуля жовта'));
    const into = await createIngredient(ingredientInput('цибуля ріпчаста'));
    await createDish(
      dishInput('Суп', [
        { name: 'цибуля жовта', amount: 100 },
        { name: 'цибуля ріпчаста', amount: 50 },
      ]),
    );

    await mergeIngredients(from.id, into.id);

    const [dish] = await listDishes();
    const detail = await getDishById(dish!.dish.id);
    expect(detail?.dish.ingredients).toHaveLength(1);
    expect(detail?.dish.ingredients[0]?.amount).toBe(150);
    expect(detail?.dish.ingredients[0]?.unit).toBe('g');
  });

  it('converts to the base unit when the two lines use different units', async () => {
    const from = await createIngredient(ingredientInput('цибуля жовта'));
    const into = await createIngredient(
      ingredientInput('цибуля ріпчаста', { avgWeightG: 100 }),
    );
    await createDish(
      dishInput('Суп', [
        { name: 'цибуля жовта', amount: 2, unit: 'pcs' },
        { name: 'цибуля ріпчаста', amount: 50, unit: 'g' },
      ]),
    );

    await mergeIngredients(from.id, into.id);

    const [dish] = await listDishes();
    const detail = await getDishById(dish!.dish.id);
    // 2 pcs at 100 g each, plus 50 g.
    expect(detail?.dish.ingredients[0]?.amount).toBe(250);
    expect(detail?.dish.ingredients[0]?.unit).toBe('g');
  });

  it('refuses when two lines cannot be reconciled, changing nothing', async () => {
    const from = await createIngredient(ingredientInput('цибуля жовта'));
    // No avgWeightG, so pieces cannot be converted to grams.
    const into = await createIngredient(ingredientInput('цибуля ріпчаста'));
    await createDish(
      dishInput('Суп', [
        { name: 'цибуля жовта', amount: 2, unit: 'pcs' },
        { name: 'цибуля ріпчаста', amount: 50, unit: 'g' },
      ]),
    );

    await expect(mergeIngredients(from.id, into.id)).rejects.toThrow(IncompatibleMergeError);

    expect(await listIngredients()).toHaveLength(2);
    const [dish] = await listDishes();
    expect((await getDishById(dish!.dish.id))?.dish.ingredients).toHaveLength(2);
  });

  it('refuses when the base units differ', async () => {
    const from = await createIngredient(ingredientInput('олія', { baseUnit: 'ml' }));
    const into = await createIngredient(ingredientInput('олія соняшникова'));

    await expect(mergeIngredients(from.id, into.id)).rejects.toThrow(IncompatibleMergeError);
  });

  it('refuses to merge an ingredient into itself', async () => {
    const only = await createIngredient(ingredientInput('морква'));
    await expect(mergeIngredients(only.id, only.id)).rejects.toThrow(IncompatibleMergeError);
  });

  it('moves pack sizes without creating a second default', async () => {
    const from = await createIngredient(
      ingredientInput('цибуля жовта', {
        packSizes: [{ sizeInBaseUnit: 500, label: '500 г', isDefault: true }],
      }),
    );
    const into = await createIngredient(
      ingredientInput('цибуля ріпчаста', {
        packSizes: [{ sizeInBaseUnit: 1000, label: '1 кг', isDefault: true }],
      }),
    );

    const merged = await mergeIngredients(from.id, into.id);

    expect(merged.packSizes).toHaveLength(2);
    expect(merged.packSizes.filter((pack) => pack.isDefault)).toHaveLength(1);
  });
});

// --- Ratings ---------------------------------------------------------------

describe('ratings', () => {
  it('upserts rather than failing on a second rating', async () => {
    const user = await ensureUser('Тестувальник');
    await createIngredient(ingredientInput('морква'));
    const dish = await createDish(dishInput('Гарнір', [{ name: 'морква', amount: 100 }]));

    await rateDishById({ userId: user.id, dishId: dish.dish.id, score: 3 });
    await rateDishById({ userId: user.id, dishId: dish.dish.id, score: 5 });

    const detail = await getDishById(dish.dish.id);
    expect(detail?.ratings).toHaveLength(1);
    expect(detail?.ratings[0]?.score).toBe(5);
  });

  it('rejects a score outside 1..5', async () => {
    const user = await ensureUser('Тестувальник');
    await createIngredient(ingredientInput('морква'));
    const dish = await createDish(dishInput('Гарнір', [{ name: 'морква', amount: 100 }]));

    await expect(
      rateDishById({ userId: user.id, dishId: dish.dish.id, score: 6 }),
    ).rejects.toThrow(InvalidInputError);
  });

  it('normalises an average into 0..1 and keeps unrated distinct from bad', () => {
    expect(normalizedAverageRating([])).toBeNull();
    expect(normalizedAverageRating([{ userId: 1, dishId: 1, score: 1 }])).toBe(0);
    expect(normalizedAverageRating([{ userId: 1, dishId: 1, score: 5 }])).toBe(1);
    expect(
      normalizedAverageRating([
        { userId: 1, dishId: 1, score: 4 },
        { userId: 2, dishId: 1, score: 2 },
      ]),
    ).toBe(0.5);
  });
});
