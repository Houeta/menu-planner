import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';

import { startOfWeek } from '@/domain/dates';
import { BASE_UNITS, CATEGORIES, MEAL_TYPES, UNITS } from '@/domain/types';
import { today } from '@/lib/clock';
import { createDishSchema } from '@/schemas/dish';
import { createIngredientSchema } from '@/schemas/ingredient';
import {
  createDish,
  getDishByName,
  listDishes,
  requireDishByName,
  updateDish,
} from '@/services/dishes';
import { isServiceError } from '@/services/errors';
import {
  addIngredientAlias,
  createIngredient,
  lookupIngredientByName,
  mergeIngredientsByName,
  searchIngredients,
} from '@/services/ingredients';
import {
  generateAndSaveMenu,
  getCurrentMenu,
  getMenuById,
  getMenuByWeek,
  replaceSlot,
} from '@/services/menus';
import { rateDish } from '@/services/ratings';
import { getShoppingList } from '@/services/shopping';
import { toDishView, toIngredientView, toMenuView, toShoppingListView } from './views';

/**
 * MCP tools (SPEC §8) — a thin wrapper over `services/`.
 *
 * There are NO rules in this file. It renames fields between the snake_case tool
 * API and the camelCase domain, and it passes structured errors through unchanged.
 * SPEC §8 is explicit that validation and deduplication live on the server: a dish
 * added by a model must pass exactly the same ingredient checks as the browser
 * form, or the catalogue rots through the channel that is supposed to be the most
 * convenient.
 *
 * Tools take NAMES wherever a person would use a name. A model writes `Борщ`, not
 * `dish_id: 7`. Ids appear only where SPEC uses them.
 */

/**
 * Mutable by necessity, not by choice: the SDK's `CallToolResult` declares
 * `content` as a mutable array, and a `readonly` one is not assignable to it.
 * Nothing here mutates the value after construction.
 */
type ToolResult = {
  content: { type: 'text'; text: string }[];
  isError?: boolean;
};

function asJson(payload: unknown): ToolResult {
  return { content: [{ type: 'text', text: JSON.stringify(payload, null, 2) }] };
}

/**
 * Runs a service call, converting a domain error into the exact structured payload
 * SPEC §8 specifies. Returned verbatim so a model can self-correct in one turn from
 * the suggestions it contains.
 */
async function run(operation: () => Promise<unknown>): Promise<ToolResult> {
  try {
    return asJson(await operation());
  } catch (error) {
    if (isServiceError(error)) {
      return { ...asJson(error.toPayload()), isError: true };
    }
    // Never leak internals — and never the bearer token — to the client.
    console.error('MCP tool failed:', error);
    return {
      ...asJson({ error: 'internal_error', message: 'Внутрішня помилка сервера.' }),
      isError: true,
    };
  }
}

/** Seeds come from the wrapper: the domain generator never calls Math.random. */
function randomSeed(): number {
  return Math.floor(Math.random() * 2_147_483_647);
}

const DEFAULT_SEARCH_LIMIT = 20;

export function registerMenuPlannerTools(server: McpServer): void {
  // --- Ingredients ---------------------------------------------------------

  server.registerTool(
    'list_ingredients',
    {
      title: 'Список інгредієнтів',
      description:
        'Search the ingredient catalogue. Matches canonical names AND aliases, so ' +
        '"лук" finds "цибуля ріпчаста". Always call this before creating an ' +
        'ingredient. Omit query to list everything.',
      inputSchema: {
        query: z.string().optional(),
        category: z.enum(CATEGORIES).optional(),
        limit: z.number().int().min(1).max(100).optional(),
      },
    },
    async ({ query, category, limit }) =>
      run(async () => {
        const hits = await searchIngredients({
          ...(query === undefined ? {} : { query }),
          ...(category === undefined ? {} : { category }),
          limit: limit ?? DEFAULT_SEARCH_LIMIT,
        });
        return hits.map((hit) => ({
          ...toIngredientView(hit.ingredient),
          matched_on: hit.matchedOn,
          matched_text: hit.matchedText,
          confidence: Number(hit.confidence.toFixed(2)),
        }));
      }),
  );

  server.registerTool(
    'get_ingredient',
    {
      title: 'Знайти інгредієнт',
      description:
        'Look up one ingredient by canonical name or alias. When nothing matches ' +
        'confidently it returns { found: false, suggestions } instead of failing, ' +
        'so you can pick an existing row rather than inventing a duplicate.',
      inputSchema: { name: z.string().min(1) },
    },
    async ({ name }) =>
      run(async () => {
        const result = await lookupIngredientByName(name);
        return result.found
          ? { found: true, ingredient: toIngredientView(result.ingredient) }
          : { found: false, suggestions: result.suggestions };
      }),
  );

  server.registerTool(
    'create_ingredient',
    {
      title: 'Створити інгредієнт',
      description:
        'Create a new ingredient. REFUSES when a similar or identical name already ' +
        'exists, returning suggestions — pass confirm_new: true only if it is ' +
        'genuinely a different product. category and is_pantry_staple are required. ' +
        'Leave kcal_per_100 out when unknown; it is never treated as zero.',
      inputSchema: {
        canonical_name: z.string().min(2),
        base_unit: z.enum(BASE_UNITS),
        category: z.enum(CATEGORIES),
        kcal_per_100: z.number().nonnegative().nullable().optional(),
        density_g_per_ml: z.number().positive().nullable().optional(),
        avg_weight_g: z.number().positive().nullable().optional(),
        aliases: z.array(z.string()).optional(),
        is_pantry_staple: z.boolean().optional(),
        shelf_life_days: z.number().int().positive().nullable().optional(),
        confirm_new: z.boolean().optional(),
      },
    },
    async (input) =>
      run(async () => {
        const parsed = createIngredientSchema.parse({
          canonicalName: input.canonical_name,
          baseUnit: input.base_unit,
          category: input.category,
          kcalPer100: input.kcal_per_100 ?? null,
          densityGPerMl: input.density_g_per_ml ?? null,
          avgWeightG: input.avg_weight_g ?? null,
          aliases: input.aliases ?? [],
          isPantryStaple: input.is_pantry_staple ?? false,
          shelfLifeDays: input.shelf_life_days ?? null,
          confirmNew: input.confirm_new ?? false,
        });
        return toIngredientView(await createIngredient(parsed));
      }),
  );

  server.registerTool(
    'add_ingredient_alias',
    {
      title: 'Додати аліас',
      description:
        'Attach an alternative name to an existing ingredient. This is how synonyms ' +
        'are handled — "томати" → "помідори свіжі" — because no string similarity ' +
        'relates words that share no letters. Prefer this over creating a duplicate.',
      inputSchema: { ingredient_name: z.string().min(1), alias: z.string().min(2) },
    },
    async ({ ingredient_name, alias }) =>
      run(async () => {
        const found = await lookupIngredientByName(ingredient_name);
        if (!found.found) {
          return { error: 'ingredient_not_found', suggestions: found.suggestions };
        }
        return toIngredientView(await addIngredientAlias(found.ingredient.id, alias));
      }),
  );

  server.registerTool(
    'merge_ingredients',
    {
      title: 'Обʼєднати інгредієнти',
      description:
        'Fold one ingredient into another: recipe lines and aliases move over, the ' +
        'old name is kept as an alias, and the duplicate is deleted. Use this instead ' +
        'of deleting — an ingredient used by a dish can never be deleted.',
      inputSchema: { from_name: z.string().min(1), into_name: z.string().min(1) },
    },
    async ({ from_name, into_name }) =>
      run(async () => toIngredientView(await mergeIngredientsByName(from_name, into_name))),
  );

  // --- Dishes --------------------------------------------------------------

  server.registerTool(
    'list_dishes',
    {
      title: 'Список страв',
      description: 'List dishes, optionally filtered by meal type or a name search.',
      inputSchema: {
        meal_type: z.enum(MEAL_TYPES).optional(),
        query: z.string().optional(),
        include_archived: z.boolean().optional(),
      },
    },
    async ({ meal_type, query, include_archived }) =>
      run(async () => {
        const summaries = await listDishes({
          ...(meal_type === undefined ? {} : { mealType: meal_type }),
          ...(query === undefined ? {} : { query }),
          includeArchived: include_archived ?? false,
        });
        return summaries.map((summary) => toDishView(summary.dish, summary.kcal));
      }),
  );

  server.registerTool(
    'get_dish',
    {
      title: 'Картка страви',
      description:
        'One dish with its ingredients, computed calories and both ratings. ' +
        'kcal_is_estimate means some ingredient has unknown energy, so the figure is ' +
        'a minimum.',
      inputSchema: { name: z.string().min(1) },
    },
    async ({ name }) =>
      run(async () => {
        const detail = await getDishByName(name);
        if (detail === null) return { found: false, name };
        return toDishView(detail.dish, detail.kcal, {
          ingredients: detail.dish.ingredients,
          ratings: detail.ratings,
        });
      }),
  );

  server.registerTool(
    'create_dish',
    {
      title: 'Створити страву',
      description:
        'Create a dish. Ingredient names are free text and are resolved against the ' +
        'catalogue BEFORE anything is written — one unrecognised name aborts the ' +
        'whole call and returns suggestions. Atomic: either the whole dish or ' +
        'nothing. Call list_ingredients for each ingredient first.',
      inputSchema: {
        name: z.string().min(2),
        meal_types: z.array(z.enum(MEAL_TYPES)).min(1),
        cook_time_min: z.number().int().min(0),
        ingredients: z
          .array(
            z.object({
              name: z.string().min(1),
              amount: z.number().positive(),
              unit: z.enum(UNITS),
              is_optional: z.boolean().optional(),
              note: z.string().optional(),
            }),
          )
          .min(1),
        base_servings: z.number().int().min(1).optional(),
        prep_ahead_hours: z.number().int().min(0).nullable().optional(),
        batch_friendly: z.boolean().optional(),
        recipe_url: z.string().url().nullable().optional(),
        notes: z.string().nullable().optional(),
        kcal_override: z.number().positive().nullable().optional(),
      },
    },
    async (input) =>
      run(async () => {
        const parsed = createDishSchema.parse({
          name: input.name,
          mealTypes: input.meal_types,
          baseServings: input.base_servings ?? 2,
          cookTimeMin: input.cook_time_min,
          prepAheadHours: input.prep_ahead_hours ?? null,
          batchFriendly: input.batch_friendly ?? false,
          recipeUrl: input.recipe_url ?? null,
          notes: input.notes ?? null,
          kcalOverride: input.kcal_override ?? null,
          ingredients: input.ingredients.map((line) => ({
            name: line.name,
            amount: line.amount,
            unit: line.unit,
            isOptional: line.is_optional ?? false,
            note: line.note ?? null,
          })),
        });
        const created = await createDish(parsed);
        return toDishView(created.dish, created.kcal, {
          ingredients: created.dish.ingredients,
        });
      }),
  );

  server.registerTool(
    'update_dish',
    {
      title: 'Оновити страву',
      description:
        'Patch an existing dish, found by name. Only the fields you pass change. ' +
        'Passing ingredients replaces the whole list and re-resolves every name.',
      inputSchema: {
        name: z.string().min(1),
        new_name: z.string().min(2).optional(),
        meal_types: z.array(z.enum(MEAL_TYPES)).min(1).optional(),
        cook_time_min: z.number().int().min(0).optional(),
        base_servings: z.number().int().min(1).optional(),
        prep_ahead_hours: z.number().int().min(0).nullable().optional(),
        batch_friendly: z.boolean().optional(),
        recipe_url: z.string().url().nullable().optional(),
        notes: z.string().nullable().optional(),
        kcal_override: z.number().positive().nullable().optional(),
        is_archived: z.boolean().optional(),
        ingredients: z
          .array(
            z.object({
              name: z.string().min(1),
              amount: z.number().positive(),
              unit: z.enum(UNITS),
              is_optional: z.boolean().optional(),
              note: z.string().optional(),
            }),
          )
          .min(1)
          .optional(),
      },
    },
    async (input) =>
      run(async () => {
        const existing = await requireDishByName(input.name);

        const updated = await updateDish({
          id: existing.dish.id,
          ...(input.new_name === undefined ? {} : { name: input.new_name }),
          ...(input.meal_types === undefined ? {} : { mealTypes: input.meal_types }),
          ...(input.cook_time_min === undefined ? {} : { cookTimeMin: input.cook_time_min }),
          ...(input.base_servings === undefined ? {} : { baseServings: input.base_servings }),
          ...(input.prep_ahead_hours === undefined
            ? {}
            : { prepAheadHours: input.prep_ahead_hours }),
          ...(input.batch_friendly === undefined ? {} : { batchFriendly: input.batch_friendly }),
          ...(input.recipe_url === undefined ? {} : { recipeUrl: input.recipe_url }),
          ...(input.notes === undefined ? {} : { notes: input.notes }),
          ...(input.kcal_override === undefined ? {} : { kcalOverride: input.kcal_override }),
          ...(input.ingredients === undefined
            ? {}
            : {
                ingredients: input.ingredients.map((line) => ({
                  name: line.name,
                  amount: line.amount,
                  unit: line.unit,
                  isOptional: line.is_optional ?? false,
                  note: line.note ?? null,
                })),
              }),
        });

        return toDishView(updated.dish, updated.kcal, {
          ingredients: updated.dish.ingredients,
        });
      }),
  );

  server.registerTool(
    'rate_dish',
    {
      title: 'Оцінити страву',
      description:
        'Set one person\'s score for a dish, 1 to 5. Re-rating overwrites. Ratings ' +
        'are the generator\'s strongest input, so never invent them.',
      inputSchema: {
        user_name: z.string().min(1),
        dish_name: z.string().min(1),
        score: z.number().int().min(1).max(5),
      },
    },
    async ({ user_name, dish_name, score }) =>
      run(async () => {
        const rating = await rateDish({ userName: user_name, dishName: dish_name, score });
        return { user_id: rating.userId, dish_id: rating.dishId, score: rating.score };
      }),
  );

  // --- Menus and shopping --------------------------------------------------

  server.registerTool(
    'generate_menu',
    {
      title: 'Скласти меню',
      description:
        'Generate and save a weekly menu as a draft. week_start must be a Monday. ' +
        'Locked slots from an existing menu for that week are preserved. Returns the ' +
        'saved menu; unfilled slots mean no dish passed the constraints.',
      inputSchema: {
        week_start: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
        daily_kcal_min: z.number().positive(),
        daily_kcal_max: z.number().positive(),
        servings_per_meal: z.number().int().min(1).optional(),
        min_days_between_repeats: z.number().int().min(0).optional(),
        weekday_max_cook_min: z.number().int().min(0).optional(),
        allow_leftovers: z.boolean().optional(),
        meal_types: z.array(z.enum(MEAL_TYPES)).min(1).optional(),
        seed: z.number().int().optional(),
      },
    },
    async (input) =>
      run(async () => {
        const enabled = input.meal_types ?? MEAL_TYPES;
        const menu = await generateAndSaveMenu(
          {
            weekStart: input.week_start,
            slots: MEAL_TYPES.map((mealType) => ({
              mealType,
              enabled: enabled.includes(mealType),
            })),
            dailyKcalMin: input.daily_kcal_min,
            dailyKcalMax: input.daily_kcal_max,
            servingsPerMeal: input.servings_per_meal ?? 2,
            minDaysBetweenRepeats: input.min_days_between_repeats ?? 10,
            weekdayMaxCookMin: input.weekday_max_cook_min ?? 40,
            allowLeftovers: input.allow_leftovers ?? true,
          },
          input.seed ?? randomSeed(),
        );
        return toMenuView(menu);
      }),
  );

  server.registerTool(
    'get_menu',
    {
      title: 'Отримати меню',
      description:
        'The menu for a given week, or the current week when week_start is omitted. ' +
        'Any date works — it is normalised to that week\'s Monday.',
      inputSchema: {
        week_start: z
          .string()
          .regex(/^\d{4}-\d{2}-\d{2}$/)
          .optional(),
      },
    },
    async ({ week_start }) =>
      run(async () => {
        const menu =
          week_start === undefined
            ? await getCurrentMenu(today())
            : await getMenuByWeek(startOfWeek(week_start));

        return menu === null ? { found: false } : toMenuView(menu);
      }),
  );

  server.registerTool(
    'replace_slot',
    {
      title: 'Замінити слот',
      description:
        'Change one meal without regenerating the week. Omit dish_name to let the ' +
        'scorer pick another option using the rest of the week as context. Locked ' +
        'slots are refused.',
      inputSchema: {
        menu_id: z.number().int().positive(),
        date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
        meal_type: z.enum(MEAL_TYPES),
        dish_name: z.string().min(1).optional(),
      },
    },
    async ({ menu_id, date, meal_type, dish_name }) =>
      run(async () => {
        const dishId =
          dish_name === undefined ? null : (await requireDishByName(dish_name)).dish.id;

        const menu = await replaceSlot(menu_id, date, meal_type, dishId, randomSeed());
        return toMenuView(menu);
      }),
  );

  server.registerTool(
    'get_shopping_list',
    {
      title: 'Список покупок',
      description:
        'Aggregated shopping list for a menu, grouped by shop section and rounded to ' +
        'pack sizes. Meals covered by leftovers contribute nothing. for_dishes shows ' +
        'which dishes are at risk if an item is unavailable.',
      inputSchema: { menu_id: z.number().int().positive() },
    },
    async ({ menu_id }) =>
      run(async () => {
        const { list } = await getShoppingList(menu_id);
        return toShoppingListView(list);
      }),
  );

  server.registerTool(
    'get_menu_by_id',
    {
      title: 'Меню за id',
      description: 'Fetch a menu by its numeric id, as returned by generate_menu.',
      inputSchema: { menu_id: z.number().int().positive() },
    },
    async ({ menu_id }) =>
      run(async () => {
        const menu = await getMenuById(menu_id);
        return menu === null ? { found: false } : toMenuView(menu);
      }),
  );
}
