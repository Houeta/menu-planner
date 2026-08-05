'use server';

import { revalidatePath } from 'next/cache';

import { BASE_UNITS, CATEGORIES, type BaseUnit, type Category } from '@/domain/types';
import { runAction, type ActionResult } from '@/lib/action-result';
import { createDishSchema } from '@/schemas/dish';
import { createIngredientSchema } from '@/schemas/ingredient';
import { rateDishByIdSchema } from '@/schemas/rating';
import { storeDishImage } from '@/services/dish-images';
import { createDish } from '@/services/dishes';
import { InvalidInputError } from '@/services/errors';
import { createIngredient, searchIngredients } from '@/services/ingredients';
import { rateDishById } from '@/services/ratings';

/**
 * Server Actions for the dish catalogue.
 *
 * Mutations from the UI go through Server Actions rather than API routes (SPEC
 * §1); route handlers are reserved for webhooks, MCP and cron. Ingredient search
 * is a read, but it is an action too — that keeps the autocomplete on the same
 * code path as everything else instead of adding a public endpoint.
 *
 * Every action returns an `ActionResult`. Throwing would let Next collapse the
 * structured ingredient suggestions into an opaque production error, which is the
 * one thing that must survive: it is how a person fixes the form in one step.
 */

/** Just enough of an ingredient for the client to recompute calories locally. */
export type PickedIngredient = {
  readonly id: number;
  readonly canonicalName: string;
  readonly baseUnit: BaseUnit;
  readonly kcalPer100: number | null;
  readonly densityGPerMl: number | null;
  readonly avgWeightG: number | null;
  readonly category: Category;
  /** Which name matched the query, so an alias hit is not confusing. */
  readonly matchedText: string;
  readonly matchedOn: 'canonical' | 'alias';
};

const SEARCH_LIMIT = 8;

export async function searchIngredientsAction(
  query: string,
): Promise<ActionResult<readonly PickedIngredient[]>> {
  return runAction(async () => {
    const hits = await searchIngredients({ query, limit: SEARCH_LIMIT });

    return hits.map((hit) => ({
      id: hit.ingredient.id,
      canonicalName: hit.ingredient.canonicalName,
      baseUnit: hit.ingredient.baseUnit,
      kcalPer100: hit.ingredient.kcalPer100,
      densityGPerMl: hit.ingredient.densityGPerMl,
      avgWeightG: hit.ingredient.avgWeightG,
      category: hit.ingredient.category,
      matchedText: hit.matchedText,
      matchedOn: hit.matchedOn,
    }));
  });
}

export type CreateIngredientFields = {
  readonly canonicalName: string;
  readonly baseUnit: string;
  readonly category: string;
  readonly kcalPer100: string;
  readonly avgWeightG: string;
  readonly confirmNew: boolean;
};

/** Parses a numeric form field; empty means "unknown", which is not zero. */
function optionalNumber(raw: string): number | null {
  const trimmed = raw.trim();
  if (trimmed.length === 0) return null;

  const value = Number(trimmed.replace(',', '.'));
  if (!Number.isFinite(value)) {
    throw new InvalidInputError(`«${raw}» не схоже на число`);
  }
  return value;
}

function assertEnumMember<T extends string>(
  value: string,
  allowed: readonly T[],
  field: string,
): T {
  const match = allowed.find((candidate) => candidate === value);
  if (match === undefined) {
    throw new InvalidInputError(`Некоректне значення поля ${field}`);
  }
  return match;
}

/**
 * Creates an ingredient from the inline panel in the dish form.
 *
 * Offered only after the person has seen the suggestions and rejected them, which
 * is what SPEC §7 asks for. `confirmNew` carries that rejection to the service, so
 * the duplicate guard stays on the server rather than becoming a UI convention.
 */
export async function createIngredientAction(
  fields: CreateIngredientFields,
): Promise<ActionResult<PickedIngredient>> {
  return runAction(async () => {
    const input = createIngredientSchema.parse({
      canonicalName: fields.canonicalName,
      baseUnit: assertEnumMember(fields.baseUnit, BASE_UNITS, 'одиниця'),
      category: assertEnumMember(fields.category, CATEGORIES, 'категорія'),
      kcalPer100: optionalNumber(fields.kcalPer100),
      avgWeightG: optionalNumber(fields.avgWeightG),
      confirmNew: fields.confirmNew,
    });

    const created = await createIngredient(input);
    revalidatePath('/ingredients');

    return {
      id: created.id,
      canonicalName: created.canonicalName,
      baseUnit: created.baseUnit,
      kcalPer100: created.kcalPer100,
      densityGPerMl: created.densityGPerMl,
      avgWeightG: created.avgWeightG,
      category: created.category,
      matchedText: created.canonicalName,
      matchedOn: 'canonical' as const,
    };
  });
}

export type DishFormPayload = {
  readonly name: string;
  readonly mealTypes: readonly string[];
  readonly baseServings: number;
  readonly cookTimeMin: number;
  readonly prepAheadHours: number | null;
  readonly batchFriendly: boolean;
  readonly recipeUrl: string | null;
  readonly imageUrl: string | null;
  readonly notes: string | null;
  readonly kcalOverride: number | null;
  readonly ingredients: readonly {
    readonly name: string;
    readonly amount: number;
    readonly unit: string;
    readonly isOptional: boolean;
    readonly note: string | null;
  }[];
};

export async function createDishAction(
  payload: DishFormPayload,
): Promise<ActionResult<{ readonly id: number }>> {
  return runAction(async () => {
    // Zod validates shape; the service resolves ingredient names and enforces
    // catalogue integrity. Neither job belongs to the form.
    const input = createDishSchema.parse(payload);
    const created = await createDish(input);

    revalidatePath('/dishes');
    revalidatePath('/');

    return { id: created.dish.id };
  });
}

/**
 * Stores an uploaded photo and returns the path to reference it by.
 *
 * Separate from `createDishAction` on purpose: the dish form posts JSON, and a file
 * needs `FormData`. Uploading on selection also means the person sees the picture
 * before committing the dish, and an abandoned form leaves at most one orphaned
 * file rather than a half-saved dish.
 */
export async function uploadDishImageAction(
  formData: FormData,
): Promise<ActionResult<{ readonly url: string }>> {
  return runAction(async () => {
    const file = formData.get('image');
    if (!(file instanceof File)) {
      throw new InvalidInputError('Файл не отримано');
    }

    const stored = await storeDishImage(file);
    return { url: stored.url };
  });
}

export async function rateDishAction(
  userId: number,
  dishId: number,
  score: number,
): Promise<ActionResult<{ readonly score: number }>> {
  return runAction(async () => {
    const input = rateDishByIdSchema.parse({ userId, dishId, score });
    const rating = await rateDishById(input);

    revalidatePath(`/dishes/${dishId}`);
    revalidatePath('/dishes');

    return { score: rating.score };
  });
}

/**
 * Form-submission variant used by the dish card.
 *
 * Rating is the single most common interaction and the one the generator depends
 * on most, so it is a plain `<form>` with one submit button per score — it works
 * with JavaScript disabled and needs no client component.
 */
export async function rateDishFormAction(formData: FormData): Promise<void> {
  const result = await rateDishAction(
    Number(formData.get('userId')),
    Number(formData.get('dishId')),
    Number(formData.get('score')),
  );

  if (!result.ok) {
    // Nothing to render into: a failed rating is a bug, not user error, since the
    // buttons can only submit values in range.
    console.error('Rating failed:', result.error);
  }
}
