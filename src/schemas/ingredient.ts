import { z } from 'zod';

import { BASE_UNITS, CATEGORIES } from '@/domain/types';

/**
 * Ingredient input validation.
 *
 * Defined once and reused by Server Actions, MCP tools and bot handlers
 * (CLAUDE.md rule 4). Enum members come from `domain/types.ts`, so the database
 * column, the validator and the UI select cannot drift apart.
 *
 * Note what is NOT here: duplicate detection. Whether `томати` already exists is
 * a question about catalogue state, not about the shape of a request, and SPEC §8
 * requires it to live on the server in `services/`. Putting it in a schema would
 * split the rule across two layers.
 */

/** Pure fat is ~900 kcal/100 g; anything above this is a typo. */
const MAX_KCAL_PER_100 = 1000;
/** Honey is ~1.42 g/ml; nothing edible is denser by much. */
const MAX_DENSITY_G_PER_ML = 5;
/** A watermelon is ~10 kg. */
const MAX_AVG_WEIGHT_G = 20_000;
const MAX_SHELF_LIFE_DAYS = 3650;

export const ingredientNameSchema = z
  .string()
  .trim()
  .min(2, 'Назва має містити хоча б 2 символи')
  .max(80, 'Назва занадто довга');

export const packSizeInputSchema = z.object({
  sizeInBaseUnit: z.number().positive().finite(),
  label: z.string().trim().min(1).max(40),
  isDefault: z.boolean().default(false),
});

export type PackSizeInput = z.infer<typeof packSizeInputSchema>;

export const createIngredientSchema = z.object({
  canonicalName: ingredientNameSchema,
  baseUnit: z.enum(BASE_UNITS),
  category: z.enum(CATEGORIES),
  /** `null` means UNKNOWN and is a legitimate value — never coerce it to 0. */
  kcalPer100: z.number().nonnegative().max(MAX_KCAL_PER_100).nullable().default(null),
  densityGPerMl: z
    .number()
    .positive()
    .max(MAX_DENSITY_G_PER_ML)
    .nullable()
    .default(null),
  avgWeightG: z.number().positive().max(MAX_AVG_WEIGHT_G).nullable().default(null),
  aliases: z.array(ingredientNameSchema).max(20).default([]),
  packSizes: z.array(packSizeInputSchema).max(10).default([]),
  isPantryStaple: z.boolean().default(false),
  shelfLifeDays: z
    .number()
    .int()
    .positive()
    .max(MAX_SHELF_LIFE_DAYS)
    .nullable()
    .default(null),
  /**
   * Explicit acknowledgement that a near-duplicate is intentional (SPEC §8).
   * Without it the service refuses when fuzzy matching finds a similar name.
   */
  confirmNew: z.boolean().default(false),
});

export type CreateIngredientInput = z.infer<typeof createIngredientSchema>;

/**
 * Editable columns only.
 *
 * `canonicalName` goes through `renameIngredient` (it needs a collision check),
 * `aliases` and `packSizes` have their own endpoints because they are separate
 * tables, and `baseUnit` is immutable — changing it would reinterpret every
 * recipe amount already recorded against this ingredient.
 */
export const updateIngredientSchema = createIngredientSchema
  .omit({
    canonicalName: true,
    baseUnit: true,
    aliases: true,
    packSizes: true,
    confirmNew: true,
  })
  .partial();

export type UpdateIngredientInput = z.infer<typeof updateIngredientSchema>;

export const renameIngredientSchema = z.object({
  id: z.number().int().positive(),
  canonicalName: ingredientNameSchema,
});

export const addAliasSchema = z.object({
  ingredientName: ingredientNameSchema,
  alias: ingredientNameSchema,
});

export const mergeIngredientsSchema = z.object({
  fromName: ingredientNameSchema,
  intoName: ingredientNameSchema,
});

export const searchIngredientsSchema = z.object({
  query: z.string().trim().max(80).optional(),
  category: z.enum(CATEGORIES).optional(),
  limit: z.number().int().min(1).max(100).default(20),
});

export type SearchIngredientsInput = z.infer<typeof searchIngredientsSchema>;
