import { createRng, type Rng } from './random';
import {
  CATEGORIES,
  MEAL_TYPES,
  type Category,
  type DishIngredientWithIngredient,
  type DishWithIngredients,
  type Ingredient,
  type MealType,
  type PackSize,
  type Unit,
} from './types';

/**
 * Deterministic catalogue builder for tests.
 *
 * A hand-written 24-dish fixture would run to hundreds of lines and could not be
 * varied, whereas the property test in SPEC §12 wants many different catalogues as
 * well as many seeds. Everything here is derived from a numeric seed, so a failing
 * round is reproducible from that number alone.
 *
 * The generated data is shaped to make the generator's scoring observable:
 *
 * - Ingredients are drawn from a shared pool, so overlap between dishes is
 *   reachable. A catalogue of dishes with disjoint ingredients would score every
 *   candidate identically and the overlap weight would be untestable.
 * - Roughly a fifth are pantry staples, which must be ignored by overlap and
 *   perishable scoring.
 * - Roughly a sixth are perishable, so `perishableRisk` has something to penalise.
 * - Each meal type gets enough dishes to fill a week without repeating.
 * - Amounts are scaled so per-serving calories land in a plausible band, which is
 *   what makes the calorie constraint meaningful rather than trivially satisfied.
 */

const CREATED_AT = '2026-08-01T00:00:00.000Z';

const PANTRY_EVERY = 5;
const PERISHABLE_EVERY = 6;
const MIN_INGREDIENTS_PER_DISH = 4;
const MAX_INGREDIENTS_PER_DISH = 7;
const MIN_TARGET_KCAL_PER_SERVING = 320;
const MAX_TARGET_KCAL_PER_SERVING = 700;

export type CatalogueOptions = {
  readonly dishCount?: number;
  readonly ingredientCount?: number;
  /** Force every dish to serve every meal type; useful for focused tests. */
  readonly allMealTypes?: boolean;
};

export type Catalogue = {
  readonly ingredients: readonly Ingredient[];
  readonly dishes: readonly DishWithIngredients[];
  readonly packSizesByIngredientId: ReadonlyMap<number, readonly PackSize[]>;
};

function pickCategory(index: number): Category {
  return CATEGORIES[index % CATEGORIES.length] ?? 'other';
}

function makeIngredient(index: number, rng: Rng): Ingredient {
  const id = index + 1;
  const isPantryStaple = id % PANTRY_EVERY === 0;
  const isPerishable = id % PERISHABLE_EVERY === 0 && !isPantryStaple;

  // A few piece-counted and volume ingredients keep unit conversion in play.
  const baseUnit = id % 11 === 0 ? 'pcs' : id % 7 === 0 ? 'ml' : 'g';

  return {
    id,
    canonicalName: `Інгредієнт ${id}`,
    baseUnit,
    densityGPerMl: baseUnit === 'ml' ? 0.9 + rng() * 0.3 : null,
    avgWeightG: baseUnit === 'pcs' ? 40 + Math.floor(rng() * 80) : null,
    kcalPer100: 30 + Math.floor(rng() * 370),
    category: pickCategory(index),
    isPantryStaple,
    shelfLifeDays: isPerishable ? 2 + Math.floor(rng() * 4) : null,
    createdAt: CREATED_AT,
  };
}

/**
 * Meal types for a dish.
 *
 * Every dish gets a primary meal type by rotation, guaranteeing even coverage, and
 * some get a second one — the same mix the real catalogue has.
 */
function mealTypesFor(index: number, rng: Rng, allMealTypes: boolean): readonly MealType[] {
  if (allMealTypes) return MEAL_TYPES;

  const primary = MEAL_TYPES[index % MEAL_TYPES.length] ?? 'dinner';
  if (rng() < 0.35) {
    const secondary = MEAL_TYPES[(index + 1) % MEAL_TYPES.length] ?? 'lunch';
    return secondary === primary ? [primary] : [primary, secondary];
  }
  return [primary];
}

function chooseIngredients(
  pool: readonly Ingredient[],
  rng: Rng,
): readonly Ingredient[] {
  const count =
    MIN_INGREDIENTS_PER_DISH +
    Math.floor(rng() * (MAX_INGREDIENTS_PER_DISH - MIN_INGREDIENTS_PER_DISH + 1));

  const chosen: Ingredient[] = [];
  const taken = new Set<number>();

  while (chosen.length < count && taken.size < pool.length) {
    // Bias toward the front of the pool so dishes genuinely share ingredients.
    const biased = Math.floor(rng() ** 1.6 * pool.length);
    const candidate = pool[Math.min(biased, pool.length - 1)];
    if (candidate === undefined || taken.has(candidate.id)) continue;

    taken.add(candidate.id);
    chosen.push(candidate);
  }

  return chosen;
}

function unitFor(ingredient: Ingredient, rng: Rng): Unit {
  if (ingredient.baseUnit === 'pcs') return 'pcs';
  if (ingredient.baseUnit === 'ml') return rng() < 0.3 ? 'tbsp' : 'ml';
  return rng() < 0.15 ? 'kg' : 'g';
}

/** Converts a gram amount into the chosen unit so calories stay on target. */
function amountInUnit(grams: number, unit: Unit, ingredient: Ingredient): number {
  switch (unit) {
    case 'kg':
      return Math.round((grams / 1000) * 100) / 100;
    case 'tbsp':
      return Math.max(1, Math.round(grams / 15));
    case 'pcs': {
      const weight = ingredient.avgWeightG ?? 50;
      return Math.max(1, Math.round(grams / weight));
    }
    default:
      return Math.max(1, Math.round(grams));
  }
}

function makeDish(
  index: number,
  pool: readonly Ingredient[],
  rng: Rng,
  allMealTypes: boolean,
): DishWithIngredients {
  const id = index + 1;
  const chosen = chooseIngredients(pool, rng);
  const baseServings = rng() < 0.4 ? 4 : 2;

  const targetPerServing =
    MIN_TARGET_KCAL_PER_SERVING +
    rng() * (MAX_TARGET_KCAL_PER_SERVING - MIN_TARGET_KCAL_PER_SERVING);

  // Scale a nominal 100 g of each ingredient so the dish hits its target.
  const kcalPerHundred = chosen.reduce(
    (sum, ingredient) => sum + (ingredient.kcalPer100 ?? 0),
    0,
  );
  const scale = kcalPerHundred === 0 ? 1 : (targetPerServing * baseServings) / kcalPerHundred;

  const ingredients: readonly DishIngredientWithIngredient[] = chosen.map(
    (ingredient, position) => {
      const unit = unitFor(ingredient, rng);
      // Pantry staples appear in small quantities, like real seasoning.
      const grams = ingredient.isPantryStaple ? 3 + rng() * 8 : 100 * scale;

      return {
        dishId: id,
        ingredientId: ingredient.id,
        amount: amountInUnit(grams, unit, ingredient),
        unit,
        isOptional: position > 0 && rng() < 0.1,
        note: null,
        ingredient,
      };
    },
  );

  // A batch-friendly dish must take real effort to be a leftovers candidate.
  const isSlow = rng() < 0.3;
  const cookTimeMin = isSlow ? 50 + Math.floor(rng() * 60) : 10 + Math.floor(rng() * 35);

  return {
    id,
    name: `Страва ${id}`,
    mealTypes: mealTypesFor(index, rng, allMealTypes),
    baseServings,
    cookTimeMin,
    prepAheadHours: rng() < 0.1 ? 12 : null,
    batchFriendly: isSlow && rng() < 0.7,
    recipeUrl: null,
    imageUrl: null,
    notes: null,
    kcalOverride: null,
    isArchived: false,
    createdAt: CREATED_AT,
    ingredients,
  };
}

export function makeCatalogue(seed: number, options: CatalogueOptions = {}): Catalogue {
  const rng = createRng(seed);
  const ingredientCount = options.ingredientCount ?? 40;
  const dishCount = options.dishCount ?? 24;
  const allMealTypes = options.allMealTypes ?? false;

  const ingredients = Array.from({ length: ingredientCount }, (_, index) =>
    makeIngredient(index, rng),
  );

  const dishes = Array.from({ length: dishCount }, (_, index) =>
    makeDish(index, ingredients, rng, allMealTypes),
  );

  const packSizesByIngredientId = new Map<number, readonly PackSize[]>();
  for (const ingredient of ingredients) {
    // Two thirds of ingredients have a pack size, matching the real catalogue.
    if (ingredient.id % 3 === 0) continue;

    const size = ingredient.baseUnit === 'pcs' ? 10 : 500;
    packSizesByIngredientId.set(ingredient.id, [
      {
        id: ingredient.id,
        ingredientId: ingredient.id,
        sizeInBaseUnit: size,
        label: `${size} ${ingredient.baseUnit}`,
        isDefault: true,
      },
    ]);
  }

  return { ingredients, dishes, packSizesByIngredientId };
}
