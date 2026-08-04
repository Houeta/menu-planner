import { z } from 'zod';

import { MAX_RATING, MIN_RATING } from '@/domain/types';

/** Ratings arrive from the dish card, from MCP `rate_dish` and from the bot. */
export const ratingScoreSchema = z
  .number()
  .int()
  .min(MIN_RATING, `Оцінка не може бути меншою за ${MIN_RATING}`)
  .max(MAX_RATING, `Оцінка не може бути більшою за ${MAX_RATING}`);

export const rateDishSchema = z.object({
  userName: z.string().trim().min(1).max(80),
  dishName: z.string().trim().min(1).max(120),
  score: ratingScoreSchema,
});

export type RateDishInput = z.infer<typeof rateDishSchema>;

export const rateDishByIdSchema = z.object({
  userId: z.number().int().positive(),
  dishId: z.number().int().positive(),
  score: ratingScoreSchema,
});

export type RateDishByIdInput = z.infer<typeof rateDishByIdSchema>;
