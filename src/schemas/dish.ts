import { z } from 'zod';

import { isAllowedImageSource } from '@/domain/images';
import { MEAL_TYPES, UNITS } from '@/domain/types';

/**
 * Dish input validation, shared by the browser form, MCP `create_dish` and the
 * bot (CLAUDE.md rule 4).
 *
 * Ingredients arrive as FREE TEXT, not ids. That is deliberate: a model calling
 * `create_dish` writes `помідори`, and a person types the same thing. Resolving
 * that text to a catalogue row — including refusing when it is ambiguous — is the
 * service's job, so both channels go through identical logic (SPEC §8).
 */

const MAX_COOK_TIME_MIN = 1440;
const MAX_PREP_AHEAD_HOURS = 72;
const MAX_SERVINGS = 20;
const MAX_INGREDIENTS_PER_DISH = 60;
const MAX_KCAL_OVERRIDE = 5000;

export const dishNameSchema = z
  .string()
  .trim()
  .min(2, 'Назва має містити хоча б 2 символи')
  .max(120, 'Назва занадто довга');

export const dishIngredientInputSchema = z.object({
  /** Canonical name or alias; resolved by `services/ingredients.resolveNames`. */
  name: z.string().trim().min(1, 'Вкажіть інгредієнт').max(80),
  amount: z.number().positive('Кількість має бути більшою за нуль').finite(),
  unit: z.enum(UNITS),
  isOptional: z.boolean().default(false),
  note: z.string().trim().max(200).nullable().default(null),
});

export type DishIngredientInput = z.infer<typeof dishIngredientInputSchema>;

export const createDishSchema = z.object({
  name: dishNameSchema,
  mealTypes: z
    .array(z.enum(MEAL_TYPES))
    .min(1, 'Виберіть хоча б один прийом їжі')
    .max(MEAL_TYPES.length),
  baseServings: z.number().int().min(1).max(MAX_SERVINGS).default(2),
  cookTimeMin: z.number().int().min(0).max(MAX_COOK_TIME_MIN),
  prepAheadHours: z
    .number()
    .int()
    .min(0)
    .max(MAX_PREP_AHEAD_HOURS)
    .nullable()
    .default(null),
  batchFriendly: z.boolean().default(false),
  recipeUrl: z.url('Посилання виглядає некоректним').nullable().default(null),
  /**
   * A pasted `https` link or an uploaded photo's path — one field for both.
   *
   * Validated by the domain rather than by `z.url()`, because an app-served path is
   * not a URL and a `data:` URL is one. MCP and the bot get the same rule for free.
   */
  imageUrl: z
    .string()
    .trim()
    .refine(
      isAllowedImageSource,
      'Потрібне https-посилання на зображення або завантажене фото',
    )
    .nullable()
    .default(null),
  notes: z.string().trim().max(2000).nullable().default(null),
  /** kcal per serving; overrides the computed value when set (SPEC §3). */
  kcalOverride: z.number().positive().max(MAX_KCAL_OVERRIDE).nullable().default(null),
  ingredients: z
    .array(dishIngredientInputSchema)
    .min(1, 'Додайте хоча б один інгредієнт')
    .max(MAX_INGREDIENTS_PER_DISH),
});

export type CreateDishInput = z.infer<typeof createDishSchema>;

export const updateDishSchema = createDishSchema.partial().extend({
  id: z.number().int().positive(),
});

export type UpdateDishInput = z.infer<typeof updateDishSchema>;

export const listDishesSchema = z.object({
  query: z.string().trim().max(120).optional(),
  mealType: z.enum(MEAL_TYPES).optional(),
  includeArchived: z.boolean().default(false),
});

export type ListDishesInput = z.infer<typeof listDishesSchema>;
