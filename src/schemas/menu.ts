import { z } from 'zod';

import { MEAL_TYPES } from '@/domain/types';

/**
 * Menu generation parameters, shared by the web form, MCP `generate_menu` and the
 * Sunday cron job.
 *
 * The defaults are SPEC §5's starting values. They are stored verbatim in
 * `menus.params` so a week can be regenerated with identical settings.
 */

const MAX_DAILY_KCAL = 10_000;
const MAX_COOK_TIME_MIN = 600;
const MAX_REPEAT_DAYS = 90;

export const isoDateSchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Дата має бути у форматі РРРР-ММ-ДД');

export const slotConfigSchema = z.object({
  mealType: z.enum(MEAL_TYPES),
  enabled: z.boolean(),
});

export const generatorWeightsSchema = z
  .object({
    rating: z.number().min(0).max(5),
    overlap: z.number().min(0).max(5),
    variety: z.number().min(0).max(5),
    time: z.number().min(0).max(5),
    perish: z.number().min(0).max(5),
    jitter: z.number().min(0).max(1),
  })
  .partial();

export const generateParamsSchema = z
  .object({
    weekStart: isoDateSchema,
    slots: z.array(slotConfigSchema).min(1),
    dailyKcalMin: z.number().positive().max(MAX_DAILY_KCAL),
    dailyKcalMax: z.number().positive().max(MAX_DAILY_KCAL),
    servingsPerMeal: z.number().int().min(1).max(20).default(2),
    minDaysBetweenRepeats: z.number().int().min(0).max(MAX_REPEAT_DAYS).default(10),
    weekdayMaxCookMin: z.number().int().min(0).max(MAX_COOK_TIME_MIN).default(40),
    allowLeftovers: z.boolean().default(true),
    weights: generatorWeightsSchema.optional(),
    seed: z.number().int().optional(),
  })
  .refine((params) => params.dailyKcalMax >= params.dailyKcalMin, {
    message: 'Максимум калорій не може бути меншим за мінімум',
    path: ['dailyKcalMax'],
  })
  .refine((params) => params.slots.some((slot) => slot.enabled), {
    message: 'Виберіть хоча б один прийом їжі',
    path: ['slots'],
  });

export type GenerateParamsInput = z.infer<typeof generateParamsSchema>;

export const replaceSlotSchema = z.object({
  menuId: z.number().int().positive(),
  date: isoDateSchema,
  mealType: z.enum(MEAL_TYPES),
  /** Omitted means "pick another option for me". */
  dishId: z.number().int().positive().nullable().default(null),
});

export const setSlotLockedSchema = z.object({
  menuId: z.number().int().positive(),
  date: isoDateSchema,
  mealType: z.enum(MEAL_TYPES),
  isLocked: z.boolean(),
});

export const toggleShoppingCheckSchema = z.object({
  menuId: z.number().int().positive(),
  ingredientId: z.number().int().positive(),
  isChecked: z.boolean(),
});

/** Sensible defaults for a fresh generation form. */
export const DEFAULT_GENERATE_FORM = {
  dailyKcalMin: 1800,
  dailyKcalMax: 2400,
  servingsPerMeal: 2,
  minDaysBetweenRepeats: 10,
  weekdayMaxCookMin: 40,
  allowLeftovers: true,
} as const;
