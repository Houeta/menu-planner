import { and, eq } from 'drizzle-orm';

import { getDb, type Database } from '@/db/client';
import { INGREDIENT_WITH, hydrateIngredient } from '@/db/hydrate';
import {
  dishIngredients,
  dishes,
  ingredientAliases,
  ingredients,
  packSizes,
} from '@/db/schema';
import {
  AUTO_MATCH_THRESHOLD,
  findExactName,
  matchIngredientName,
  normalizeName,
  type IngredientMatch,
  type IngredientNameIndexEntry,
} from '@/domain/fuzzy';
import {
  categoryOrder,
  type Category,
  type IngredientWithDetails,
  type Unit,
} from '@/domain/types';
import { toBaseUnit } from '@/domain/units';
import { timestamp } from '@/lib/clock';
import type {
  CreateIngredientInput,
  PackSizeInput,
  SearchIngredientsInput,
  UpdateIngredientInput,
} from '@/schemas/ingredient';
import {
  DuplicateAliasError,
  DuplicateIngredientError,
  IncompatibleMergeError,
  IngredientInUseError,
  InvalidInputError,
  SimilarIngredientExistsError,
  ingredientNotFound,
  type IngredientSuggestion,
  type UnresolvedIngredient,
} from './errors';

/**
 * The ingredient catalogue — the part of the system most able to break quietly.
 *
 * Every write path funnels through the same duplicate defences, because the
 * browser form and MCP `create_dish` must behave identically (SPEC §2). If the
 * catalogue accumulates eight spellings of "onion", the generator's
 * ingredient-overlap scoring silently stops finding anything and the shopping
 * list turns into noise — with no error anywhere to notice.
 *
 * Search and comparison happen in JavaScript over the normalised form rather than
 * in SQL: SQLite's `LOWER()` and `LIKE` only fold ASCII, so `Цибуля` and `цибуля`
 * are different strings to SQLite. With a catalogue of dozens of ingredients
 * (SPEC §1), loading it to match in memory costs nothing.
 */

// --- Name index ------------------------------------------------------------

async function loadNameIndex(db: Database): Promise<readonly IngredientNameIndexEntry[]> {
  const rows = await db.query.ingredients.findMany({
    columns: { id: true, canonicalName: true },
    with: { aliases: { columns: { alias: true } } },
  });

  return rows.map((row) => ({
    id: row.id,
    canonicalName: row.canonicalName,
    aliases: row.aliases.map((entry) => entry.alias),
  }));
}

function toSuggestions(matches: readonly IngredientMatch[]): readonly IngredientSuggestion[] {
  return matches.map((match) => ({
    name: match.canonicalName,
    confidence: Number(match.confidence.toFixed(2)),
  }));
}

function byCategoryThenName(
  a: IngredientWithDetails,
  b: IngredientWithDetails,
): number {
  return (
    categoryOrder(a.category) - categoryOrder(b.category) ||
    a.canonicalName.localeCompare(b.canonicalName, 'uk')
  );
}

/** Rejects a payload whose own names collide before the database sees it. */
function assertDistinctNames(names: readonly string[]): void {
  const seen = new Map<string, string>();
  for (const name of names) {
    const normalized = normalizeName(name);
    const previous = seen.get(normalized);
    if (previous !== undefined) {
      throw new InvalidInputError(
        `«${previous}» і «${name}» — це та сама назва після нормалізації`,
        { aliases: [`Дублікат: ${name}`] },
      );
    }
    seen.set(normalized, name);
  }
}

// --- Reads -----------------------------------------------------------------

export async function listIngredients(
  options: { readonly category?: Category } = {},
): Promise<readonly IngredientWithDetails[]> {
  const db = await getDb();
  const rows = await db.query.ingredients.findMany({
    where: options.category === undefined ? undefined : eq(ingredients.category, options.category),
    with: INGREDIENT_WITH,
  });

  return rows.map(hydrateIngredient).sort(byCategoryThenName);
}

export async function getIngredientById(id: number): Promise<IngredientWithDetails | null> {
  const db = await getDb();
  const row = await db.query.ingredients.findFirst({
    where: eq(ingredients.id, id),
    with: INGREDIENT_WITH,
  });
  return row === undefined ? null : hydrateIngredient(row);
}

export async function requireIngredientById(id: number): Promise<IngredientWithDetails> {
  const ingredient = await getIngredientById(id);
  if (ingredient === null) throw ingredientNotFound(id);
  return ingredient;
}

export type IngredientSearchHit = {
  readonly ingredient: IngredientWithDetails;
  readonly confidence: number;
  readonly matchedOn: 'canonical' | 'alias';
  /** Which name matched — shown in the UI so an alias hit is not confusing. */
  readonly matchedText: string;
};

/**
 * Autocomplete backing. Searches canonical names AND aliases in one pass, so
 * typing `лук` surfaces `цибуля ріпчаста` (SPEC §7).
 */
export async function searchIngredients(
  input: SearchIngredientsInput,
): Promise<readonly IngredientSearchHit[]> {
  const query = input.query?.trim() ?? '';

  if (query.length === 0) {
    const all = await listIngredients(
      input.category === undefined ? {} : { category: input.category },
    );
    return all.slice(0, input.limit).map((ingredient) => ({
      ingredient,
      confidence: 1,
      matchedOn: 'canonical' as const,
      matchedText: ingredient.canonicalName,
    }));
  }

  const db = await getDb();
  const index = await loadNameIndex(db);
  const matches = matchIngredientName(query, index, { limit: input.limit });
  if (matches.length === 0) return [];

  const byId = new Map(
    (await listIngredients()).map((ingredient) => [ingredient.id, ingredient]),
  );

  return matches.flatMap((match) => {
    const ingredient = byId.get(match.id);
    if (ingredient === undefined) return [];
    if (input.category !== undefined && ingredient.category !== input.category) return [];
    return [
      {
        ingredient,
        confidence: match.confidence,
        matchedOn: match.matchedOn,
        matchedText: match.matchedText,
      },
    ];
  });
}

export type IngredientLookup =
  | { readonly found: true; readonly ingredient: IngredientWithDetails }
  | { readonly found: false; readonly suggestions: readonly IngredientSuggestion[] };

/**
 * Looks up one name, returning suggestions instead of `null` when it misses.
 * This is what MCP `get_ingredient` returns (SPEC §8).
 */
export async function lookupIngredientByName(name: string): Promise<IngredientLookup> {
  const db = await getDb();
  const index = await loadNameIndex(db);

  const exact = findExactName(name, index);
  if (exact !== null) {
    return { found: true, ingredient: await requireIngredientById(exact.id) };
  }

  const matches = matchIngredientName(name, index);
  const best = matches[0];
  if (best !== undefined && best.confidence >= AUTO_MATCH_THRESHOLD) {
    return { found: true, ingredient: await requireIngredientById(best.id) };
  }

  return { found: false, suggestions: toSuggestions(matches) };
}

// --- Resolution ------------------------------------------------------------

export type ResolvedIngredientRef = {
  readonly input: string;
  readonly ingredientId: number;
  readonly canonicalName: string;
  readonly confidence: number;
};

export type ResolveIngredientsResult = {
  readonly resolved: readonly ResolvedIngredientRef[];
  readonly unresolved: readonly UnresolvedIngredient[];
};

/**
 * Turns free-text ingredient names into catalogue references.
 *
 * The single most important function in M1. A name is accepted outright only on
 * an exact normalised hit or a fuzzy score at or above 0.90; anything weaker
 * comes back as unresolved WITH suggestions, so the caller — person or model —
 * makes the decision rather than the system guessing and creating a duplicate.
 */
export async function resolveIngredientNames(
  names: readonly string[],
): Promise<ResolveIngredientsResult> {
  const db = await getDb();
  const index = await loadNameIndex(db);

  const resolved: ResolvedIngredientRef[] = [];
  const unresolved: UnresolvedIngredient[] = [];

  for (const input of names) {
    const exact = findExactName(input, index);
    if (exact !== null) {
      resolved.push({
        input,
        ingredientId: exact.id,
        canonicalName: exact.canonicalName,
        confidence: 1,
      });
      continue;
    }

    const matches = matchIngredientName(input, index);
    const best = matches[0];
    if (best !== undefined && best.confidence >= AUTO_MATCH_THRESHOLD) {
      resolved.push({
        input,
        ingredientId: best.id,
        canonicalName: best.canonicalName,
        confidence: best.confidence,
      });
      continue;
    }

    unresolved.push({ input, suggestions: toSuggestions(matches) });
  }

  return { resolved, unresolved };
}

// --- Writes ----------------------------------------------------------------

export async function createIngredient(
  input: CreateIngredientInput,
): Promise<IngredientWithDetails> {
  const db = await getDb();
  const index = await loadNameIndex(db);

  assertDistinctNames([input.canonicalName, ...input.aliases]);

  // Computed before the exact check so a refusal on either path can offer
  // candidates rather than a bare "already taken".
  const similar = matchIngredientName(input.canonicalName, index);

  const exact = findExactName(input.canonicalName, index);
  if (exact !== null) {
    throw new DuplicateIngredientError(
      input.canonicalName,
      exact.canonicalName,
      exact.id,
      toSuggestions(similar),
    );
  }

  for (const alias of input.aliases) {
    const owner = findExactName(alias, index);
    if (owner !== null) throw new DuplicateAliasError(alias, owner.canonicalName);
  }

  // SPEC §8: a near-duplicate needs an explicit confirmation, not a silent insert.
  if (!input.confirmNew && similar.length > 0) {
    throw new SimilarIngredientExistsError(input.canonicalName, toSuggestions(similar));
  }

  const id = await db.transaction(async (tx) => {
    const [row] = await tx
      .insert(ingredients)
      .values({
        canonicalName: input.canonicalName,
        baseUnit: input.baseUnit,
        category: input.category,
        kcalPer100: input.kcalPer100,
        densityGPerMl: input.densityGPerMl,
        avgWeightG: input.avgWeightG,
        isPantryStaple: input.isPantryStaple,
        shelfLifeDays: input.shelfLifeDays,
        createdAt: timestamp(),
      })
      .returning({ id: ingredients.id });

    if (row === undefined) throw new Error('Insert returned no ingredient id');

    if (input.aliases.length > 0) {
      await tx
        .insert(ingredientAliases)
        .values(input.aliases.map((alias) => ({ ingredientId: row.id, alias })));
    }

    if (input.packSizes.length > 0) {
      await tx
        .insert(packSizes)
        .values(input.packSizes.map((pack) => ({ ...pack, ingredientId: row.id })));
    }

    return row.id;
  });

  return requireIngredientById(id);
}

export async function updateIngredient(
  id: number,
  patch: UpdateIngredientInput,
): Promise<IngredientWithDetails> {
  await requireIngredientById(id);

  if (Object.keys(patch).length > 0) {
    const db = await getDb();
    await db.update(ingredients).set(patch).where(eq(ingredients.id, id));
  }

  return requireIngredientById(id);
}

export async function renameIngredient(
  id: number,
  canonicalName: string,
): Promise<IngredientWithDetails> {
  const db = await getDb();
  const index = await loadNameIndex(db);

  const exact = findExactName(canonicalName, index);
  if (exact !== null && exact.id !== id) {
    throw new DuplicateIngredientError(canonicalName, exact.canonicalName, exact.id);
  }

  await db.update(ingredients).set({ canonicalName }).where(eq(ingredients.id, id));
  return requireIngredientById(id);
}

export async function addIngredientAlias(
  ingredientId: number,
  alias: string,
): Promise<IngredientWithDetails> {
  const db = await getDb();
  const index = await loadNameIndex(db);

  const owner = findExactName(alias, index);
  if (owner !== null) {
    // Already pointing at the right ingredient: nothing to do, not an error.
    if (owner.id === ingredientId) return requireIngredientById(ingredientId);
    throw new DuplicateAliasError(alias, owner.canonicalName);
  }

  await requireIngredientById(ingredientId);
  await db.insert(ingredientAliases).values({ ingredientId, alias });
  return requireIngredientById(ingredientId);
}

export async function removeIngredientAlias(
  ingredientId: number,
  alias: string,
): Promise<IngredientWithDetails> {
  const db = await getDb();
  await db
    .delete(ingredientAliases)
    .where(
      and(
        eq(ingredientAliases.ingredientId, ingredientId),
        eq(ingredientAliases.alias, alias),
      ),
    );
  return requireIngredientById(ingredientId);
}

/** Replaces the whole pack-size set; simpler than diffing for a handful of rows. */
export async function replacePackSizes(
  ingredientId: number,
  packs: readonly PackSizeInput[],
): Promise<IngredientWithDetails> {
  await requireIngredientById(ingredientId);
  const db = await getDb();

  await db.transaction(async (tx) => {
    await tx.delete(packSizes).where(eq(packSizes.ingredientId, ingredientId));
    if (packs.length > 0) {
      await tx.insert(packSizes).values(packs.map((pack) => ({ ...pack, ingredientId })));
    }
  });

  return requireIngredientById(ingredientId);
}

/** Dishes referencing an ingredient; empty means it is safe to delete. */
async function findUsage(db: Database, ingredientId: number): Promise<readonly string[]> {
  const rows = await db
    .select({ name: dishes.name })
    .from(dishIngredients)
    .innerJoin(dishes, eq(dishes.id, dishIngredients.dishId))
    .where(eq(dishIngredients.ingredientId, ingredientId));

  return rows.map((row) => row.name);
}

/** Deletion is refused while any dish uses the ingredient (SPEC §3). */
export async function deleteIngredient(id: number): Promise<void> {
  const db = await getDb();
  const ingredient = await requireIngredientById(id);

  const usage = await findUsage(db, id);
  if (usage.length > 0) throw new IngredientInUseError(ingredient.canonicalName, usage);

  await db.delete(ingredients).where(eq(ingredients.id, id));
}

// --- Merge -----------------------------------------------------------------

type DishLine = {
  readonly dishId: number;
  readonly amount: number;
  readonly unit: Unit;
  readonly isOptional: boolean;
  readonly note: string | null;
};

type CombinedLine = {
  readonly amount: number;
  readonly unit: Unit;
};

/**
 * Sums two lines of the same dish that ended up pointing at one ingredient.
 *
 * Units are usually identical, in which case the amounts just add. When they
 * differ, both are converted to the ingredient's base unit — and if either cannot
 * be converted (pieces with no average weight), the merge is refused rather than
 * adding millilitres to pieces.
 */
function combineLines(
  first: DishLine,
  second: DishLine,
  context: IngredientWithDetails,
  dishName: string,
  fromName: string,
  intoName: string,
): CombinedLine {
  if (first.unit === second.unit) {
    return { amount: first.amount + second.amount, unit: first.unit };
  }

  const a = toBaseUnit(first.amount, first.unit, context);
  const b = toBaseUnit(second.amount, second.unit, context);

  if (a.unit !== b.unit) {
    throw new IncompatibleMergeError(
      fromName,
      intoName,
      `у страві «${dishName}» кількості вказані в несумісних одиницях ` +
        `(${first.unit} і ${second.unit}), і привести їх до однієї не вдалося`,
    );
  }

  return { amount: a.amount + b.amount, unit: a.unit };
}

/**
 * Folds one ingredient into another, then deletes the duplicate (SPEC §8).
 *
 * The interesting case is a dish that already lists BOTH: repointing its line
 * would violate `PRIMARY KEY (dish_id, ingredient_id)`, so the amounts are summed
 * instead. Analysis runs before the transaction so failures name the offending
 * dish rather than surfacing a raw constraint error.
 */
export async function mergeIngredients(
  fromId: number,
  intoId: number,
): Promise<IngredientWithDetails> {
  const db = await getDb();
  const from = await requireIngredientById(fromId);
  const into = await requireIngredientById(intoId);

  if (fromId === intoId) {
    throw new IncompatibleMergeError(
      from.canonicalName,
      into.canonicalName,
      'це той самий інгредієнт',
    );
  }

  // Recipe lines keep the unit the user typed, so a differing base unit would
  // silently reinterpret every amount.
  if (from.baseUnit !== into.baseUnit) {
    throw new IncompatibleMergeError(
      from.canonicalName,
      into.canonicalName,
      `різні базові одиниці (${from.baseUnit} і ${into.baseUnit}). ` +
        'Спочатку приведіть їх до однієї.',
    );
  }

  const fromLines = await db
    .select()
    .from(dishIngredients)
    .where(eq(dishIngredients.ingredientId, fromId));
  const intoLines = await db
    .select()
    .from(dishIngredients)
    .where(eq(dishIngredients.ingredientId, intoId));
  const dishNames = new Map(
    (await db.select({ id: dishes.id, name: dishes.name }).from(dishes)).map((row) => [
      row.id,
      row.name,
    ]),
  );

  const intoByDish = new Map(intoLines.map((line) => [line.dishId, line]));

  // Validate every collision up front so a failure rolls back nothing.
  const collisions = fromLines.flatMap((line) => {
    const existing = intoByDish.get(line.dishId);
    if (existing === undefined) return [];
    return [
      {
        dishId: line.dishId,
        combined: combineLines(
          line,
          existing,
          into,
          dishNames.get(line.dishId) ?? String(line.dishId),
          from.canonicalName,
          into.canonicalName,
        ),
        isOptional: line.isOptional && existing.isOptional,
        note: existing.note ?? line.note,
      },
    ];
  });

  const intoHasDefaultPack = into.packSizes.some((pack) => pack.isDefault);

  await db.transaction(async (tx) => {
    for (const collision of collisions) {
      await tx
        .update(dishIngredients)
        .set({
          amount: collision.combined.amount,
          unit: collision.combined.unit,
          isOptional: collision.isOptional,
          note: collision.note,
        })
        .where(
          and(
            eq(dishIngredients.dishId, collision.dishId),
            eq(dishIngredients.ingredientId, intoId),
          ),
        );

      await tx
        .delete(dishIngredients)
        .where(
          and(
            eq(dishIngredients.dishId, collision.dishId),
            eq(dishIngredients.ingredientId, fromId),
          ),
        );
    }

    // Remaining lines simply change owner.
    await tx
      .update(dishIngredients)
      .set({ ingredientId: intoId })
      .where(eq(dishIngredients.ingredientId, fromId));

    await tx
      .update(ingredientAliases)
      .set({ ingredientId: intoId })
      .where(eq(ingredientAliases.ingredientId, fromId));

    // Keep the old name reachable — it is exactly the synonym someone will type.
    await tx
      .insert(ingredientAliases)
      .values({ ingredientId: intoId, alias: from.canonicalName })
      .onConflictDoNothing();

    await tx
      .update(packSizes)
      .set(intoHasDefaultPack ? { ingredientId: intoId, isDefault: false } : { ingredientId: intoId })
      .where(eq(packSizes.ingredientId, fromId));

    // Cascades clear the duplicate's shopping checks.
    await tx.delete(ingredients).where(eq(ingredients.id, fromId));
  });

  return requireIngredientById(intoId);
}

export async function mergeIngredientsByName(
  fromName: string,
  intoName: string,
): Promise<IngredientWithDetails> {
  const from = await lookupIngredientByName(fromName);
  if (!from.found) throw ingredientNotFound(fromName);

  const into = await lookupIngredientByName(intoName);
  if (!into.found) throw ingredientNotFound(intoName);

  return mergeIngredients(from.ingredient.id, into.ingredient.id);
}
