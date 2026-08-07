import { eq, inArray } from 'drizzle-orm';

import { getDb } from '@/db/client';
import { DISH_WITH, hydrateDish } from '@/db/hydrate';
import { dishIngredients, dishes, menuSlots, ratings } from '@/db/schema';
import { SUGGESTION_THRESHOLD, normalizeName, similarity } from '@/domain/fuzzy';
import { computeDishKcal, type DishKcal } from '@/domain/kcal';
import type { Dish, DishWithIngredients, MealType, Rating } from '@/domain/types';
import { timestamp } from '@/lib/clock';
import type { CreateDishInput, ListDishesInput, UpdateDishInput } from '@/schemas/dish';
import {
  DuplicateDishError,
  DuplicateDishIngredientError,
  UnknownIngredientsError,
  dishNotFound,
} from './errors';
import { resolveIngredientNames } from './ingredients';

/**
 * The dish catalogue.
 *
 * Creation is atomic in the sense SPEC §8 requires: every ingredient name is
 * resolved BEFORE anything is written, and a single unresolved name aborts the
 * whole call. Half a dish is worse than no dish — it looks complete in the list
 * and quietly produces wrong calories and a wrong shopping list.
 */

export type DishSummary = {
  readonly dish: Dish;
  readonly kcal: DishKcal;
  readonly ratings: readonly Rating[];
  readonly ingredientCount: number;
};

export type DishDetail = {
  readonly dish: DishWithIngredients;
  readonly kcal: DishKcal;
  readonly ratings: readonly Rating[];
};

// --- Reads -----------------------------------------------------------------

async function loadRatingsByDish(): Promise<Map<number, Rating[]>> {
  const db = await getDb();
  const rows = await db.select().from(ratings);

  const grouped = new Map<number, Rating[]>();
  for (const row of rows) {
    const existing = grouped.get(row.dishId);
    if (existing === undefined) grouped.set(row.dishId, [row]);
    else existing.push(row);
  }
  return grouped;
}

/**
 * Matches a dish against a search box.
 *
 * Substring on the normalised form covers the common case; fuzzy similarity
 * catches a mistyped or inflected query. Both run in JavaScript because SQLite's
 * `LIKE` does not fold Cyrillic case.
 */
function matchesQuery(name: string, query: string): boolean {
  const normalizedQuery = normalizeName(query);
  if (normalizedQuery.length === 0) return true;
  if (normalizeName(name).includes(normalizedQuery)) return true;
  return similarity(query, name) >= SUGGESTION_THRESHOLD;
}

export async function listDishes(
  input: ListDishesInput = { includeArchived: false },
): Promise<readonly DishSummary[]> {
  const db = await getDb();
  const rows = await db.query.dishes.findMany({ with: DISH_WITH });
  const ratingsByDish = await loadRatingsByDish();

  return rows
    .map(hydrateDish)
    .filter((dish) => (input.includeArchived ? true : !dish.isArchived))
    .filter((dish) =>
      input.mealType === undefined ? true : dish.mealTypes.includes(input.mealType),
    )
    .filter((dish) => (input.query === undefined ? true : matchesQuery(dish.name, input.query)))
    .map((dish) => ({
      dish,
      kcal: computeDishKcal(dish),
      ratings: ratingsByDish.get(dish.id) ?? [],
      ingredientCount: dish.ingredients.length,
    }))
    .sort((a, b) => a.dish.name.localeCompare(b.dish.name, 'uk'));
}

async function loadDishRatings(dishId: number): Promise<readonly Rating[]> {
  const db = await getDb();
  return db.select().from(ratings).where(eq(ratings.dishId, dishId));
}

export async function getDishById(id: number): Promise<DishDetail | null> {
  const db = await getDb();
  const row = await db.query.dishes.findFirst({ where: eq(dishes.id, id), with: DISH_WITH });
  if (row === undefined) return null;

  const dish = hydrateDish(row);
  return { dish, kcal: computeDishKcal(dish), ratings: await loadDishRatings(dish.id) };
}

export async function requireDishById(id: number): Promise<DishDetail> {
  const detail = await getDishById(id);
  if (detail === null) throw dishNotFound(id);
  return detail;
}

/** Name lookup is normalised, so capitalisation differences still find the dish. */
export async function getDishByName(name: string): Promise<DishDetail | null> {
  const db = await getDb();
  const rows = await db.query.dishes.findMany({ columns: { id: true, name: true } });
  const normalized = normalizeName(name);

  const match = rows.find((row) => normalizeName(row.name) === normalized);
  return match === undefined ? null : getDishById(match.id);
}

export async function requireDishByName(name: string): Promise<DishDetail> {
  const detail = await getDishByName(name);
  if (detail === null) throw dishNotFound(name);
  return detail;
}

/** Every non-archived dish with ingredients — the generator's candidate pool. */
export async function listDishesForGenerator(): Promise<readonly DishWithIngredients[]> {
  const db = await getDb();
  const rows = await db.query.dishes.findMany({ with: DISH_WITH });
  return rows.map(hydrateDish).filter((dish) => !dish.isArchived);
}

// --- Writes ----------------------------------------------------------------

type ResolvedLine = {
  readonly ingredientId: number;
  readonly amount: number;
  readonly unit: CreateDishInput['ingredients'][number]['unit'];
  readonly isOptional: boolean;
  readonly note: string | null;
};

/**
 * Resolves recipe lines to ingredient ids, refusing on anything ambiguous.
 *
 * Two distinct failures are separated on purpose: a name that matched nothing
 * (`unknown_ingredients`, with suggestions so the caller can self-correct in one
 * turn) and two names that matched the SAME ingredient — which would violate the
 * `(dish_id, ingredient_id)` primary key and happens naturally when someone
 * writes both `помідори` and `томати`.
 */
async function resolveLines(
  lines: readonly CreateDishInput['ingredients'][number][],
): Promise<readonly ResolvedLine[]> {
  const { resolved, unresolved } = await resolveIngredientNames(
    lines.map((line) => line.name),
  );

  if (unresolved.length > 0) throw new UnknownIngredientsError(unresolved);

  const byInput = new Map(resolved.map((entry) => [entry.input, entry]));
  const seen = new Map<number, { canonicalName: string; inputs: string[] }>();

  const result = lines.map((line) => {
    const reference = byInput.get(line.name);
    if (reference === undefined) {
      // resolveIngredientNames returned neither a hit nor a miss for this input.
      throw new UnknownIngredientsError([{ input: line.name, suggestions: [] }]);
    }

    const existing = seen.get(reference.ingredientId);
    if (existing === undefined) {
      seen.set(reference.ingredientId, {
        canonicalName: reference.canonicalName,
        inputs: [line.name],
      });
    } else {
      existing.inputs.push(line.name);
    }

    return {
      ingredientId: reference.ingredientId,
      amount: line.amount,
      unit: line.unit,
      isOptional: line.isOptional,
      note: line.note,
    };
  });

  for (const [, entry] of seen) {
    if (entry.inputs.length > 1) {
      throw new DuplicateDishIngredientError(entry.canonicalName, entry.inputs);
    }
  }

  return result;
}

async function assertDishNameFree(name: string, exceptId?: number): Promise<void> {
  const db = await getDb();
  const rows = await db.query.dishes.findMany({ columns: { id: true, name: true } });
  const normalized = normalizeName(name);

  const clash = rows.find(
    (row) => normalizeName(row.name) === normalized && row.id !== exceptId,
  );
  if (clash !== undefined) throw new DuplicateDishError(clash.name);
}

export async function createDish(input: CreateDishInput): Promise<DishDetail> {
  await assertDishNameFree(input.name);
  const lines = await resolveLines(input.ingredients);

  const db = await getDb();
  const id = await db.transaction(async (tx) => {
    const [row] = await tx
      .insert(dishes)
      .values({
        name: input.name,
        mealTypes: [...input.mealTypes],
        baseServings: input.baseServings,
        cookTimeMin: input.cookTimeMin,
        prepAheadHours: input.prepAheadHours,
        batchFriendly: input.batchFriendly,
        recipeUrl: input.recipeUrl,
        imageUrl: input.imageUrl,
        notes: input.notes,
        kcalOverride: input.kcalOverride,
        createdAt: timestamp(),
      })
      .returning({ id: dishes.id });

    if (row === undefined) throw new Error('Insert returned no dish id');

    await tx
      .insert(dishIngredients)
      .values(lines.map((line) => ({ ...line, dishId: row.id })));

    return row.id;
  });

  return requireDishById(id);
}

export async function updateDish(input: UpdateDishInput): Promise<DishDetail> {
  const { id, ingredients: newLines, ...patch } = input;
  await requireDishById(id);

  if (patch.name !== undefined) await assertDishNameFree(patch.name, id);

  // Resolve before opening the transaction so a bad name changes nothing.
  const lines = newLines === undefined ? null : await resolveLines(newLines);

  const db = await getDb();
  await db.transaction(async (tx) => {
    const columns = {
      ...patch,
      ...(patch.mealTypes === undefined ? {} : { mealTypes: [...patch.mealTypes] }),
    };
    if (Object.keys(columns).length > 0) {
      await tx.update(dishes).set(columns).where(eq(dishes.id, id));
    }

    if (lines !== null) {
      await tx.delete(dishIngredients).where(eq(dishIngredients.dishId, id));
      await tx
        .insert(dishIngredients)
        .values(lines.map((line) => ({ ...line, dishId: id })));
    }
  });

  return requireDishById(id);
}

/**
 * Archives rather than deletes.
 *
 * A dish may be referenced by menus from previous weeks, and SPEC §5 excludes
 * archived dishes from generation — so archiving removes it from future planning
 * while keeping past weeks readable.
 */
export async function setDishArchived(id: number, isArchived: boolean): Promise<Dish> {
  const db = await getDb();
  const [row] = await db
    .update(dishes)
    .set({ isArchived })
    .where(eq(dishes.id, id))
    .returning();

  if (row === undefined) throw dishNotFound(id);
  return row;
}

/**
 * Removes a dish for good, together with the references that would block it.
 *
 * Archiving stays the default because it keeps past weeks readable; this exists
 * for the other case — a dish typed in by mistake or a duplicate that would
 * otherwise sit in the catalogue forever, because an archived dish is still
 * offered by every picker that lists the archive.
 *
 * The clean-up is not optional. `menu_slots.dish_id` has no cascade and foreign
 * keys are enforced (`db/client.ts`), so a bare DELETE fails. Emptying those slots
 * is not enough either: a leftovers slot points at the slot that cooks the dish via
 * `covered_by_slot_id`, and once that source cooks nothing the leftovers slot claims
 * to be covered by an empty meal — SPEC §6 then keeps its ingredients out of the
 * shopping list forever. So both columns are cleared in the same transaction, and
 * the whole thing rolls back if any step fails.
 */
export async function deleteDish(id: number): Promise<Dish> {
  const { dish } = await requireDishById(id);
  const db = await getDb();

  await db.transaction(async (tx) => {
    const cooking = await tx
      .select({ id: menuSlots.id })
      .from(menuSlots)
      .where(eq(menuSlots.dishId, id));
    const emptiedSlotIds = cooking.map((slot) => slot.id);

    if (emptiedSlotIds.length > 0) {
      await tx
        .update(menuSlots)
        .set({ coveredBySlotId: null })
        .where(inArray(menuSlots.coveredBySlotId, emptiedSlotIds));

      await tx.update(menuSlots).set({ dishId: null }).where(eq(menuSlots.dishId, id));
    }

    // `dish_ingredients` and `ratings` cascade; `menu_template_slots.dish_id` is
    // ON DELETE SET NULL. Only `menu_slots` needed hand-holding.
    await tx.delete(dishes).where(eq(dishes.id, id));
  });

  return dish;
}

/** Meal types actually present in the catalogue, for filter chips. */
export async function listUsedMealTypes(): Promise<readonly MealType[]> {
  const db = await getDb();
  const rows = await db.query.dishes.findMany({
    columns: { mealTypes: true, isArchived: true },
  });

  const used = new Set<MealType>();
  for (const row of rows) {
    if (row.isArchived) continue;
    for (const mealType of row.mealTypes) used.add(mealType);
  }
  return [...used];
}
