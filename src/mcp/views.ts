import type { DishKcal } from '@/domain/kcal';
import type { ShoppingList } from '@/domain/shopping';
import type {
  Dish,
  DishIngredientWithIngredient,
  IngredientWithDetails,
  MenuDetail,
  Rating,
} from '@/domain/types';

/**
 * Output shaping for the MCP tool API.
 *
 * Two jobs, both purely mechanical:
 *
 * 1. **snake_case.** SPEC §8 specifies snake_case tool parameters and its error
 *    payload is snake_case, so responses match instead of mixing conventions at
 *    the boundary.
 * 2. **Compactness.** A model needs enough to act, not a row dump. Every field
 *    here is one a caller can actually use for a decision.
 *
 * There is deliberately no logic in this file. Anything that decides something
 * belongs in `services/`.
 */

export type IngredientView = {
  readonly canonical_name: string;
  readonly base_unit: string;
  readonly category: string;
  readonly kcal_per_100: number | null;
  readonly aliases: readonly string[];
  readonly is_pantry_staple: boolean;
  readonly density_g_per_ml?: number;
  readonly avg_weight_g?: number;
  readonly shelf_life_days?: number;
  readonly pack_sizes?: readonly string[];
};

export function toIngredientView(ingredient: IngredientWithDetails): IngredientView {
  return {
    canonical_name: ingredient.canonicalName,
    base_unit: ingredient.baseUnit,
    category: ingredient.category,
    // `null` is meaningful: unknown, never zero (SPEC §3).
    kcal_per_100: ingredient.kcalPer100,
    aliases: ingredient.aliases,
    is_pantry_staple: ingredient.isPantryStaple,
    ...(ingredient.densityGPerMl === null ? {} : { density_g_per_ml: ingredient.densityGPerMl }),
    ...(ingredient.avgWeightG === null ? {} : { avg_weight_g: ingredient.avgWeightG }),
    ...(ingredient.shelfLifeDays === null ? {} : { shelf_life_days: ingredient.shelfLifeDays }),
    ...(ingredient.packSizes.length === 0
      ? {}
      : { pack_sizes: ingredient.packSizes.map((pack) => pack.label) }),
  };
}

export type DishView = {
  readonly name: string;
  readonly meal_types: readonly string[];
  readonly base_servings: number;
  readonly cook_time_min: number;
  readonly kcal_per_serving: number | null;
  /** True when some ingredient has no known energy, so the figure is a minimum. */
  readonly kcal_is_estimate: boolean;
  readonly batch_friendly: boolean;
  readonly is_archived: boolean;
  readonly prep_ahead_hours?: number;
  readonly recipe_url?: string;
  readonly notes?: string;
  readonly ingredients?: readonly {
    readonly name: string;
    readonly amount: number;
    readonly unit: string;
    readonly is_optional: boolean;
    readonly note?: string;
  }[];
  readonly ratings?: readonly { readonly user_id: number; readonly score: number }[];
};

/**
 * Takes a plain `Dish` so the list view can use it too; ingredient lines are passed
 * in separately when a caller has them hydrated.
 */
export function toDishView(
  dish: Dish,
  kcal: DishKcal,
  options: {
    readonly ingredients?: readonly DishIngredientWithIngredient[];
    readonly ratings?: readonly Rating[];
  } = {},
): DishView {
  return {
    name: dish.name,
    meal_types: dish.mealTypes,
    base_servings: dish.baseServings,
    cook_time_min: dish.cookTimeMin,
    kcal_per_serving: kcal.perServing,
    kcal_is_estimate: !kcal.isComplete,
    batch_friendly: dish.batchFriendly,
    is_archived: dish.isArchived,
    ...(dish.prepAheadHours === null ? {} : { prep_ahead_hours: dish.prepAheadHours }),
    ...(dish.recipeUrl === null ? {} : { recipe_url: dish.recipeUrl }),
    ...(dish.notes === null ? {} : { notes: dish.notes }),
    ...(options.ingredients === undefined
      ? {}
      : {
          ingredients: options.ingredients.map((line) => ({
            name: line.ingredient.canonicalName,
            amount: line.amount,
            unit: line.unit,
            is_optional: line.isOptional,
            ...(line.note === null ? {} : { note: line.note }),
          })),
        }),
    ...(options.ratings === undefined
      ? {}
      : {
          ratings: options.ratings.map((rating) => ({
            user_id: rating.userId,
            score: rating.score,
          })),
        }),
  };
}

export type MenuView = {
  readonly menu_id: number;
  readonly week_start: string;
  readonly status: string;
  readonly daily_kcal: readonly { readonly date: string; readonly total: number }[];
  readonly slots: readonly {
    readonly date: string;
    readonly meal_type: string;
    readonly dish_name: string | null;
    readonly servings: number;
    /** True when this meal is leftovers: nothing to cook, nothing to buy. */
    readonly is_leftovers: boolean;
    readonly leftovers_from?: string;
    readonly is_locked: boolean;
  }[];
};

export function toMenuView(
  menu: MenuDetail & { readonly kcalByDate: ReadonlyMap<string, number> },
): MenuView {
  const dateById = new Map(menu.slots.map((slot) => [slot.id, slot.date]));

  return {
    menu_id: menu.id,
    week_start: menu.weekStart,
    status: menu.status,
    daily_kcal: [...menu.kcalByDate.entries()].map(([date, total]) => ({
      date,
      total: Math.round(total),
    })),
    slots: menu.slots.map((slot) => ({
      date: slot.date,
      meal_type: slot.mealType,
      dish_name: slot.dish?.name ?? null,
      servings: slot.servings,
      is_leftovers: slot.coveredBySlotId !== null,
      ...(slot.coveredBySlotId === null
        ? {}
        : { leftovers_from: dateById.get(slot.coveredBySlotId) ?? '' }),
      is_locked: slot.isLocked,
    })),
  };
}

export type ShoppingListView = {
  readonly buy: readonly ShoppingSectionView[];
  readonly check_at_home: readonly ShoppingSectionView[];
};

type ShoppingSectionView = {
  readonly category: string;
  readonly items: readonly {
    readonly name: string;
    readonly amount: number;
    readonly unit: string;
    readonly packs?: string;
    readonly for_dishes: readonly string[];
  }[];
};

export function toShoppingListView(list: ShoppingList): ShoppingListView {
  const section = (groups: ShoppingList['buy']): readonly ShoppingSectionView[] =>
    groups.map((group) => ({
      category: group.category,
      items: group.lines.map((line) => ({
        name: line.ingredient.canonicalName,
        amount: line.amount,
        unit: line.unit,
        ...(line.packs === null
          ? {}
          : { packs: `${line.packs.count} × ${line.packs.label}` }),
        // Which dishes are at risk if the shop is out of this.
        for_dishes: [...new Set(line.usedBy.map((usage) => usage.dishName))],
      })),
    }));

  return { buy: section(list.buy), check_at_home: section(list.pantry) };
}
