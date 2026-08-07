/**
 * Core domain vocabulary for Menu Planner.
 *
 * This module — and everything else under `src/domain/` — is pure TypeScript:
 * no Next.js, no Drizzle, no grammY, no I/O (SPEC §2). Persistence and transport
 * layers map their own row/DTO shapes onto these types, never the other way
 * round, so the whole domain stays portable.
 *
 * Every entity field is `readonly`: domain functions return new objects instead
 * of mutating their inputs.
 */

// --- Meal types ------------------------------------------------------------

/** Meals that can be planned per day, in display order. */
export const MEAL_TYPES = ['breakfast', 'lunch', 'dinner'] as const;

export type MealType = (typeof MEAL_TYPES)[number];

export function isMealType(value: unknown): value is MealType {
  return typeof value === 'string' && (MEAL_TYPES as readonly string[]).includes(value);
}

// --- Units (SPEC §4) -------------------------------------------------------

/** Units an ingredient's stock is tracked in. Conversion always targets one of these. */
export const BASE_UNITS = ['g', 'ml', 'pcs'] as const;

export type BaseUnit = (typeof BASE_UNITS)[number];

/** Units a recipe line may be written in. */
export const UNITS = ['g', 'kg', 'ml', 'l', 'tsp', 'tbsp', 'cup', 'pinch', 'pcs'] as const;

export type Unit = (typeof UNITS)[number];

export function isBaseUnit(value: unknown): value is BaseUnit {
  return typeof value === 'string' && (BASE_UNITS as readonly string[]).includes(value);
}

export function isUnit(value: unknown): value is Unit {
  return typeof value === 'string' && (UNITS as readonly string[]).includes(value);
}

// --- Categories (SPEC §6) --------------------------------------------------

/**
 * Fixed enum in store-walk order. The order carries meaning: the shopping list
 * is grouped by it so the printed list matches the path through the shop.
 */
export const CATEGORIES = [
  'vegetables',
  'fruits',
  'meat',
  'fish',
  'dairy',
  'eggs',
  'bread',
  'grains',
  'canned',
  'frozen',
  'spices',
  'oils',
  'sweets',
  'drinks',
  'household',
  'other',
] as const;

export type Category = (typeof CATEGORIES)[number];

export function isCategory(value: unknown): value is Category {
  return typeof value === 'string' && (CATEGORIES as readonly string[]).includes(value);
}

/** Sort key following `CATEGORIES` order; unknown categories sort last. */
export function categoryOrder(category: Category): number {
  const index = CATEGORIES.indexOf(category);
  return index === -1 ? CATEGORIES.length : index;
}

// --- Ingredients -----------------------------------------------------------

export type Ingredient = {
  readonly id: number;
  readonly canonicalName: string;
  readonly baseUnit: BaseUnit;
  /** Grams per millilitre. Required to convert between mass and volume. */
  readonly densityGPerMl: number | null;
  /** Average mass of one piece. Required to convert `pcs`. */
  readonly avgWeightG: number | null;
  /**
   * kcal per 100 g or 100 ml, matching `baseUnit`.
   * `null` means UNKNOWN and must never be treated as 0 (SPEC §3 invariant).
   */
  readonly kcalPer100: number | null;
  readonly category: Category;
  /** Salt, oil, spices, sugar: assumed to be at home, listed separately. */
  readonly isPantryStaple: boolean;
  /** `null` = does not spoil quickly. Drives the generator's perishable penalty. */
  readonly shelfLifeDays: number | null;
  readonly createdAt: string;
};

/** A retail pack: 'молоко 900 мл', 'яйця 10 шт'. */
export type PackSize = {
  readonly id: number;
  readonly ingredientId: number;
  readonly sizeInBaseUnit: number;
  readonly label: string;
  readonly isDefault: boolean;
};

export type IngredientWithDetails = Ingredient & {
  readonly aliases: readonly string[];
  readonly packSizes: readonly PackSize[];
};

// --- Dishes ----------------------------------------------------------------

export type Dish = {
  readonly id: number;
  readonly name: string;
  readonly mealTypes: readonly MealType[];
  readonly baseServings: number;
  readonly cookTimeMin: number;
  /** Hours of unattended prep needed the day before (soak, marinate). */
  readonly prepAheadHours: number | null;
  /** Still good the next day — precondition for the leftovers pass (SPEC §5). */
  readonly batchFriendly: boolean;
  readonly recipeUrl: string | null;
  /**
   * Picture of the dish: an `https` link, or the app-served path of an uploaded
   * photo. One field for both — see `domain/images.ts` for what is accepted.
   */
  readonly imageUrl: string | null;
  readonly notes: string | null;
  /** kcal PER SERVING. When set it wins over the computed value (SPEC §3). */
  readonly kcalOverride: number | null;
  readonly isArchived: boolean;
  readonly createdAt: string;
};

export type DishIngredient = {
  readonly dishId: number;
  readonly ingredientId: number;
  readonly amount: number;
  readonly unit: Unit;
  readonly isOptional: boolean;
  readonly note: string | null;
};

export type DishIngredientWithIngredient = DishIngredient & {
  readonly ingredient: Ingredient;
};

export type DishWithIngredients = Dish & {
  readonly ingredients: readonly DishIngredientWithIngredient[];
};

// --- Users and ratings -----------------------------------------------------

export type User = {
  readonly id: number;
  readonly name: string;
  readonly telegramChatId: string | null;
  /**
   * This person's own daily band; `null` when they have not set one.
   *
   * Per person rather than per household: the two people here run 1200 and
   * 1800–2000. The generator plans against the SUM (they eat from the same pots),
   * and each person's share is derived back out — see `domain/kcal-targets.ts`.
   */
  readonly dailyKcalMin: number | null;
  readonly dailyKcalMax: number | null;
  /** 'HH:MM' in APP_TIMEZONE, or `null` to disable that reminder. */
  readonly notifyBreakfast: string | null;
  readonly notifyLunch: string | null;
  readonly notifyDinner: string | null;
};

export const MIN_RATING = 1;
export const MAX_RATING = 5;

export type Rating = {
  readonly userId: number;
  readonly dishId: number;
  /** Integer in [MIN_RATING, MAX_RATING]. */
  readonly score: number;
};

// --- Menus -----------------------------------------------------------------

export const MENU_STATUSES = ['draft', 'approved', 'archived'] as const;

export type MenuStatus = (typeof MENU_STATUSES)[number];

export function isMenuStatus(value: unknown): value is MenuStatus {
  return typeof value === 'string' && (MENU_STATUSES as readonly string[]).includes(value);
}

export type MenuSlot = {
  readonly id: number;
  readonly menuId: number;
  /** 'YYYY-MM-DD'. */
  readonly date: string;
  readonly mealType: MealType;
  readonly dishId: number | null;
  readonly servings: number;
  /**
   * When set, this meal is covered by leftovers from that slot: nothing is
   * cooked and NO ingredients are added to the shopping list (SPEC §6).
   * Must point at a slot in the same menu that is not itself covered.
   */
  readonly coveredBySlotId: number | null;
  /** Pinned by hand; regeneration must leave it alone (SPEC §5 constraint 4). */
  readonly isLocked: boolean;
};

// --- Generation parameters (SPEC §5) --------------------------------------

/** Which meals of the day to plan. */
export type SlotConfig = {
  readonly mealType: MealType;
  readonly enabled: boolean;
};

/** Scoring weights. Tunable per generation run; defaults live in the generator. */
export type GeneratorWeights = {
  readonly rating: number;
  readonly overlap: number;
  readonly variety: number;
  readonly time: number;
  readonly perish: number;
  /** Upper bound of the random tie-breaker that keeps weeks from repeating. */
  readonly jitter: number;
};

/**
 * Persistable generation config, stored verbatim in `menus.params` so a week can
 * be regenerated with identical settings. Runtime inputs the generator also
 * needs (dish catalogue, ratings, history, locked slots) are NOT part of this
 * type — see `GenerateInput` in `domain/generator/types.ts`.
 */
export type GenerateParams = {
  /** Monday of the planned week, 'YYYY-MM-DD'. */
  readonly weekStart: string;
  readonly slots: readonly SlotConfig[];
  readonly dailyKcalMin: number;
  readonly dailyKcalMax: number;
  readonly servingsPerMeal: number;
  readonly minDaysBetweenRepeats: number;
  readonly weekdayMaxCookMin: number;
  readonly allowLeftovers: boolean;
  readonly weights?: Partial<GeneratorWeights>;
  /** Fixing the seed makes a run reproducible (SPEC §12). */
  readonly seed?: number;
};

export type Menu = {
  readonly id: number;
  readonly weekStart: string;
  readonly status: MenuStatus;
  readonly params: GenerateParams;
  readonly createdAt: string;
};

export type MenuWithSlots = Menu & {
  readonly slots: readonly MenuSlot[];
};

export type MenuSlotWithDish = MenuSlot & {
  readonly dish: DishWithIngredients | null;
};

/** Fully hydrated menu: what the week grid, shopping list and bot all read. */
export type MenuDetail = Menu & {
  readonly slots: readonly MenuSlotWithDish[];
};

// --- Saved menus -----------------------------------------------------------

/**
 * Why a saved week exists.
 *
 * `saved` — somebody liked the week and pressed the button, so it is meant to be
 * reused and keeps the name they gave it. `history` — the app kept a copy when the
 * week was approved. The distinction is only about presentation and pruning;
 * applying one works identically either way.
 */
export const MENU_TEMPLATE_KINDS = ['saved', 'history'] as const;

export type MenuTemplateKind = (typeof MENU_TEMPLATE_KINDS)[number];

export function isMenuTemplateKind(value: unknown): value is MenuTemplateKind {
  return (
    typeof value === 'string' &&
    (MENU_TEMPLATE_KINDS as readonly string[]).includes(value)
  );
}

/**
 * One meal of a saved week.
 *
 * Addressed by an OFFSET from Monday rather than by a date, because a template is a
 * shape applied to some future week — storing '2026-08-03' would mean every apply
 * had to re-derive the offset anyway, and a template whose dates had drifted out of
 * its own week would be unrepresentable-but-storable.
 */
export type MenuTemplateSlot = {
  /** 0 = Monday … 6 = Sunday. */
  readonly dayOffset: number;
  readonly mealType: MealType;
  /** `null` once the dish it pointed at has been deleted from the catalogue. */
  readonly dishId: number | null;
  readonly servings: number;
  /** `'<dayOffset>|<mealType>'` of the slot whose leftovers cover this one. */
  readonly coveredByKey: string | null;
};

export type MenuTemplate = {
  readonly id: number;
  readonly name: string;
  readonly kind: MenuTemplateKind;
  /** The week this snapshot was taken from, 'YYYY-MM-DD'. */
  readonly sourceWeekStart: string;
  readonly params: GenerateParams;
  readonly createdAt: string;
};

export type MenuTemplateWithSlots = MenuTemplate & {
  readonly slots: readonly MenuTemplateSlot[];
};
