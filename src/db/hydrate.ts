import type {
  Dish,
  DishIngredientWithIngredient,
  DishWithIngredients,
  Ingredient,
  IngredientWithDetails,
  PackSize,
} from '@/domain/types';
import type {
  DishIngredientRow,
  DishRow,
  IngredientAliasRow,
  IngredientRow,
  PackSizeRow,
} from './schema';

/**
 * Assembly of relational query results into domain aggregates.
 *
 * There is deliberately no row-to-entity "mapper" here: Drizzle already returns
 * booleans as booleans and JSON columns as typed arrays, so `IngredientRow` is
 * structurally `Ingredient` and a mapper would be an identity function. What
 * genuinely needs code is ASSEMBLY — flattening alias rows into a string list and
 * nesting ingredient rows inside their dish. TypeScript verifies the structural
 * compatibility; if a row and its entity ever diverge, the compiler says so here
 * and a real conversion gets written at that point.
 */

type IngredientQueryResult = IngredientRow & {
  readonly aliases: readonly Pick<IngredientAliasRow, 'alias'>[];
  readonly packSizes: readonly PackSizeRow[];
};

type DishQueryResult = DishRow & {
  readonly ingredients: readonly (DishIngredientRow & {
    readonly ingredient: IngredientRow;
  })[];
};

export function hydrateIngredient(row: IngredientQueryResult): IngredientWithDetails {
  const ingredient: Ingredient = row;
  const packSizes: readonly PackSize[] = row.packSizes;

  return {
    ...ingredient,
    aliases: row.aliases.map((entry) => entry.alias),
    packSizes,
  };
}

export function hydrateDish(row: DishQueryResult): DishWithIngredients {
  const dish: Dish = row;

  const ingredients: readonly DishIngredientWithIngredient[] = row.ingredients.map(
    (line) => ({
      dishId: line.dishId,
      ingredientId: line.ingredientId,
      amount: line.amount,
      unit: line.unit,
      isOptional: line.isOptional,
      note: line.note,
      ingredient: line.ingredient,
    }),
  );

  return { ...dish, ingredients };
}

/** The `with` clause every ingredient read shares, kept in one place. */
export const INGREDIENT_WITH = {
  aliases: { columns: { alias: true } },
  packSizes: true,
} as const;

/** The `with` clause every dish read shares. */
export const DISH_WITH = {
  ingredients: { with: { ingredient: true } },
} as const;
