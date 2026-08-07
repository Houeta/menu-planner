import { relations } from 'drizzle-orm';
import {
  index,
  integer,
  primaryKey,
  real,
  sqliteTable,
  text,
  uniqueIndex,
  type AnySQLiteColumn,
} from 'drizzle-orm/sqlite-core';

import {
  BASE_UNITS,
  CATEGORIES,
  MEAL_TYPES,
  MENU_STATUSES,
  MENU_TEMPLATE_KINDS,
  UNITS,
  type GenerateParams,
  type MealType,
} from '@/domain/types';

/**
 * Drizzle schema. Mirrors the canonical DDL in SPEC §3 exactly — column names,
 * nullability and delete behaviour included.
 *
 * Conventions:
 * - Booleans are SQLite INTEGER 0/1, exposed as `boolean` by Drizzle.
 * - Dates are TEXT: 'YYYY-MM-DD' for calendar dates, ISO-8601 UTC for instants.
 * - JSON columns are TEXT with a `$type` annotation so the domain type is the
 *   single source of truth for their shape.
 *
 * Schema changes go through `npm run db:generate`; an applied migration is never
 * edited (SPEC §14).
 */

// --- Ingredients -----------------------------------------------------------

export const ingredients = sqliteTable(
  'ingredients',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    canonicalName: text('canonical_name').notNull().unique(),
    baseUnit: text('base_unit', { enum: BASE_UNITS }).notNull(),
    densityGPerMl: real('density_g_per_ml'),
    avgWeightG: real('avg_weight_g'),
    /** NULL means UNKNOWN, never zero (SPEC §3). */
    kcalPer100: real('kcal_per_100'),
    category: text('category', { enum: CATEGORIES }).notNull(),
    isPantryStaple: integer('is_pantry_staple', { mode: 'boolean' }).notNull().default(false),
    shelfLifeDays: integer('shelf_life_days'),
    createdAt: text('created_at').notNull(),
  },
  (table) => [index('idx_ingredients_category').on(table.category)],
);

export const ingredientAliases = sqliteTable(
  'ingredient_aliases',
  {
    ingredientId: integer('ingredient_id')
      .notNull()
      .references(() => ingredients.id, { onDelete: 'cascade' }),
    alias: text('alias').notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.ingredientId, table.alias] }),
    // Globally unique: one alias can only ever mean one ingredient.
    uniqueIndex('idx_alias').on(table.alias),
  ],
);

export const packSizes = sqliteTable(
  'pack_sizes',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    ingredientId: integer('ingredient_id')
      .notNull()
      .references(() => ingredients.id, { onDelete: 'cascade' }),
    sizeInBaseUnit: real('size_in_base_unit').notNull(),
    label: text('label').notNull(),
    isDefault: integer('is_default', { mode: 'boolean' }).notNull().default(false),
  },
  (table) => [index('idx_pack_sizes_ingredient').on(table.ingredientId)],
);

// --- Dishes ----------------------------------------------------------------

export const dishes = sqliteTable(
  'dishes',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    name: text('name').notNull().unique(),
    /** JSON array, e.g. ["breakfast","dinner"]. */
    mealTypes: text('meal_types', { mode: 'json' }).$type<MealType[]>().notNull(),
    baseServings: integer('base_servings').notNull().default(2),
    cookTimeMin: integer('cook_time_min').notNull(),
    prepAheadHours: integer('prep_ahead_hours'),
    batchFriendly: integer('batch_friendly', { mode: 'boolean' }).notNull().default(false),
    recipeUrl: text('recipe_url'),
    /**
     * Picture of the dish: either an external URL the person pasted, or the
     * app-served path of a photo they uploaded (`/api/dish-images/<file>`). One
     * column for both, because everything downstream only ever needs "where do I
     * point an <img> at" — storing the two cases apart would buy nothing.
     */
    imageUrl: text('image_url'),
    notes: text('notes'),
    /** kcal per serving; wins over the computed value when set. */
    kcalOverride: real('kcal_override'),
    isArchived: integer('is_archived', { mode: 'boolean' }).notNull().default(false),
    createdAt: text('created_at').notNull(),
  },
  (table) => [index('idx_dishes_archived').on(table.isArchived)],
);

export const dishIngredients = sqliteTable(
  'dish_ingredients',
  {
    dishId: integer('dish_id')
      .notNull()
      .references(() => dishes.id, { onDelete: 'cascade' }),
    // No cascade: an ingredient in use must be merged, never deleted (SPEC §3).
    ingredientId: integer('ingredient_id')
      .notNull()
      .references(() => ingredients.id),
    amount: real('amount').notNull(),
    /** Any unit from SPEC §4; converted toward `ingredients.base_unit` on read. */
    unit: text('unit', { enum: UNITS }).notNull(),
    isOptional: integer('is_optional', { mode: 'boolean' }).notNull().default(false),
    note: text('note'),
  },
  (table) => [
    primaryKey({ columns: [table.dishId, table.ingredientId] }),
    index('idx_dish_ingredients_ingredient').on(table.ingredientId),
  ],
);

// --- Users and ratings -----------------------------------------------------

export const users = sqliteTable('users', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  name: text('name').notNull().unique(),
  telegramChatId: text('telegram_chat_id').unique(),
  /**
   * This person's own daily calorie band, replacing the single
   * `daily_kcal_target` SPEC §schema originally named (see docs/DECISIONS.md).
   *
   * Two people in one household do not share a target — 1200 and 1800–2000 are
   * both normal — and one of them wants a range while the other wants a point.
   * The generator's day budget is the SUM of these bands, because everyone eats
   * from the same pots; each person's share is then proportional to their own
   * band. A single household number could express neither fact.
   */
  dailyKcalMin: real('daily_kcal_min'),
  dailyKcalMax: real('daily_kcal_max'),
  /** 'HH:MM' in APP_TIMEZONE, or NULL to disable. */
  notifyBreakfast: text('notify_breakfast'),
  notifyLunch: text('notify_lunch'),
  notifyDinner: text('notify_dinner'),
  /**
   * One-time code issued by /settings and redeemed by `/start <code>` (SPEC §9).
   *
   * Binding a chat grants that chat this user's identity — ratings and menu
   * approvals are attributed to it — so the code is single-use and short-lived,
   * and is cleared the moment it is redeemed.
   */
  telegramLinkCode: text('telegram_link_code').unique(),
  /** ISO-8601 UTC instant after which the code is refused. */
  telegramLinkCodeExpiresAt: text('telegram_link_code_expires_at'),
});

export const ratings = sqliteTable(
  'ratings',
  {
    userId: integer('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    dishId: integer('dish_id')
      .notNull()
      .references(() => dishes.id, { onDelete: 'cascade' }),
    /** 1..5, enforced by the service layer. */
    score: integer('score').notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.userId, table.dishId] }),
    index('idx_ratings_dish').on(table.dishId),
  ],
);

// --- Menus -----------------------------------------------------------------

export const menus = sqliteTable('menus', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  /** Monday of the planned week, 'YYYY-MM-DD'. */
  weekStart: text('week_start').notNull().unique(),
  status: text('status', { enum: MENU_STATUSES }).notNull(),
  /** JSON snapshot of the generation parameters, so a week can be repeated. */
  params: text('params', { mode: 'json' }).$type<GenerateParams>().notNull(),
  createdAt: text('created_at').notNull(),
});

export const menuSlots = sqliteTable(
  'menu_slots',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    menuId: integer('menu_id')
      .notNull()
      .references(() => menus.id, { onDelete: 'cascade' }),
    date: text('date').notNull(),
    mealType: text('meal_type', { enum: MEAL_TYPES }).notNull(),
    dishId: integer('dish_id').references(() => dishes.id),
    servings: real('servings').notNull().default(2),
    /**
     * Leftovers marker: this meal is covered by the referenced slot. Nothing is
     * cooked and no ingredients are added to the shopping list (SPEC §6).
     * Self-referencing, so the column type must be annotated explicitly.
     */
    coveredBySlotId: integer('covered_by_slot_id').references((): AnySQLiteColumn => menuSlots.id),
    isLocked: integer('is_locked', { mode: 'boolean' }).notNull().default(false),
  },
  (table) => [
    uniqueIndex('idx_menu_slots_unique').on(table.menuId, table.date, table.mealType),
    index('idx_menu_slots_menu').on(table.menuId),
    index('idx_menu_slots_dish').on(table.dishId),
  ],
);

export const menuApprovals = sqliteTable(
  'menu_approvals',
  {
    menuId: integer('menu_id')
      .notNull()
      .references(() => menus.id, { onDelete: 'cascade' }),
    userId: integer('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
  },
  (table) => [primaryKey({ columns: [table.menuId, table.userId] })],
);

// --- Saved menus -----------------------------------------------------------

/**
 * A week kept for reuse.
 *
 * Separate tables rather than a JSON blob on `menus`, for one reason: `dish_id` is
 * a real foreign key. A dish deleted from the catalogue nulls the slot that
 * referenced it, so applying an old template produces a week with one empty meal
 * instead of a week that silently points at a row that no longer exists.
 */
export const menuTemplates = sqliteTable(
  'menu_templates',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    name: text('name').notNull(),
    kind: text('kind', { enum: MENU_TEMPLATE_KINDS }).notNull().default('saved'),
    /** Monday of the week this snapshot came from, 'YYYY-MM-DD'. */
    sourceWeekStart: text('source_week_start').notNull(),
    /** JSON snapshot of the generation parameters the source week was built with. */
    params: text('params', { mode: 'json' }).$type<GenerateParams>().notNull(),
    createdAt: text('created_at').notNull(),
  },
  (table) => [index('idx_menu_templates_kind').on(table.kind)],
);

export const menuTemplateSlots = sqliteTable(
  'menu_template_slots',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    templateId: integer('template_id')
      .notNull()
      .references(() => menuTemplates.id, { onDelete: 'cascade' }),
    /** 0 = Monday … 6 = Sunday. A template is a shape, not a set of dates. */
    dayOffset: integer('day_offset').notNull(),
    mealType: text('meal_type', { enum: MEAL_TYPES }).notNull(),
    // Unlike menu_slots this one nulls itself: a template must survive the deletion
    // of a dish it mentions, because it is history as much as it is a plan.
    dishId: integer('dish_id').references(() => dishes.id, { onDelete: 'set null' }),
    servings: real('servings').notNull().default(2),
    /** '<dayOffset>|<mealType>' of the slot whose leftovers cover this one. */
    coveredByKey: text('covered_by_key'),
  },
  (table) => [
    uniqueIndex('idx_menu_template_slots_unique').on(
      table.templateId,
      table.dayOffset,
      table.mealType,
    ),
    index('idx_menu_template_slots_template').on(table.templateId),
  ],
);

export const shoppingChecks = sqliteTable(
  'shopping_checks',
  {
    menuId: integer('menu_id')
      .notNull()
      .references(() => menus.id, { onDelete: 'cascade' }),
    ingredientId: integer('ingredient_id')
      .notNull()
      .references(() => ingredients.id, { onDelete: 'cascade' }),
    isChecked: integer('is_checked', { mode: 'boolean' }).notNull().default(false),
  },
  (table) => [primaryKey({ columns: [table.menuId, table.ingredientId] })],
);

// --- Relations -------------------------------------------------------------
// Declared so services can hydrate aggregates with `db.query.*.findMany({ with })`
// instead of hand-written joins and manual row grouping.

export const ingredientsRelations = relations(ingredients, ({ many }) => ({
  aliases: many(ingredientAliases),
  packSizes: many(packSizes),
  dishIngredients: many(dishIngredients),
}));

export const ingredientAliasesRelations = relations(ingredientAliases, ({ one }) => ({
  ingredient: one(ingredients, {
    fields: [ingredientAliases.ingredientId],
    references: [ingredients.id],
  }),
}));

export const packSizesRelations = relations(packSizes, ({ one }) => ({
  ingredient: one(ingredients, {
    fields: [packSizes.ingredientId],
    references: [ingredients.id],
  }),
}));

export const dishesRelations = relations(dishes, ({ many }) => ({
  ingredients: many(dishIngredients),
  ratings: many(ratings),
  slots: many(menuSlots),
}));

export const dishIngredientsRelations = relations(dishIngredients, ({ one }) => ({
  dish: one(dishes, { fields: [dishIngredients.dishId], references: [dishes.id] }),
  ingredient: one(ingredients, {
    fields: [dishIngredients.ingredientId],
    references: [ingredients.id],
  }),
}));

export const usersRelations = relations(users, ({ many }) => ({
  ratings: many(ratings),
  approvals: many(menuApprovals),
}));

export const ratingsRelations = relations(ratings, ({ one }) => ({
  user: one(users, { fields: [ratings.userId], references: [users.id] }),
  dish: one(dishes, { fields: [ratings.dishId], references: [dishes.id] }),
}));

export const menusRelations = relations(menus, ({ many }) => ({
  slots: many(menuSlots),
  approvals: many(menuApprovals),
  shoppingChecks: many(shoppingChecks),
}));

export const menuSlotsRelations = relations(menuSlots, ({ one }) => ({
  menu: one(menus, { fields: [menuSlots.menuId], references: [menus.id] }),
  dish: one(dishes, { fields: [menuSlots.dishId], references: [dishes.id] }),
}));

export const menuApprovalsRelations = relations(menuApprovals, ({ one }) => ({
  menu: one(menus, { fields: [menuApprovals.menuId], references: [menus.id] }),
  user: one(users, { fields: [menuApprovals.userId], references: [users.id] }),
}));

export const menuTemplatesRelations = relations(menuTemplates, ({ many }) => ({
  slots: many(menuTemplateSlots),
}));

export const menuTemplateSlotsRelations = relations(menuTemplateSlots, ({ one }) => ({
  template: one(menuTemplates, {
    fields: [menuTemplateSlots.templateId],
    references: [menuTemplates.id],
  }),
  dish: one(dishes, { fields: [menuTemplateSlots.dishId], references: [dishes.id] }),
}));

export const shoppingChecksRelations = relations(shoppingChecks, ({ one }) => ({
  menu: one(menus, { fields: [shoppingChecks.menuId], references: [menus.id] }),
  ingredient: one(ingredients, {
    fields: [shoppingChecks.ingredientId],
    references: [ingredients.id],
  }),
}));

// --- Row types -------------------------------------------------------------

export type IngredientRow = typeof ingredients.$inferSelect;
export type NewIngredientRow = typeof ingredients.$inferInsert;
export type IngredientAliasRow = typeof ingredientAliases.$inferSelect;
export type PackSizeRow = typeof packSizes.$inferSelect;
export type DishRow = typeof dishes.$inferSelect;
export type NewDishRow = typeof dishes.$inferInsert;
export type DishIngredientRow = typeof dishIngredients.$inferSelect;
export type UserRow = typeof users.$inferSelect;
export type RatingRow = typeof ratings.$inferSelect;
export type MenuRow = typeof menus.$inferSelect;
export type MenuSlotRow = typeof menuSlots.$inferSelect;
export type MenuTemplateRow = typeof menuTemplates.$inferSelect;
export type MenuTemplateSlotRow = typeof menuTemplateSlots.$inferSelect;
export type ShoppingCheckRow = typeof shoppingChecks.$inferSelect;
