'use server';

import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';

import { BASE_UNITS, CATEGORIES, type BaseUnit, type Category } from '@/domain/types';
import { getCurrentUserOrFirst } from '@/lib/auth';
import { runAction, type ActionResult } from '@/lib/action-result';
import { createDishSchema, updateDishSchema } from '@/schemas/dish';
import { createIngredientSchema } from '@/schemas/ingredient';
import { rateDishByIdSchema } from '@/schemas/rating';
import { storeDishImage } from '@/services/dish-images';
import { createDish, deleteDish, setDishArchived, updateDish } from '@/services/dishes';
import { InvalidInputError, isServiceError } from '@/services/errors';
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

type ParseOutcome<T> =
  | { readonly success: true; readonly data: T }
  | {
      readonly success: false;
      readonly error: { readonly issues: readonly { readonly message: string }[] };
    };

type Validator<T> = {
  readonly safeParse: (value: unknown) => ParseOutcome<T>;
};

/**
 * Validates a dish payload, keeping the schema's own sentence.
 *
 * A raw Zod throw is not a `ServiceError`, so `runAction` would log it and hand the
 * form the generic "щось пішло не так" — discarding messages like «Посилання
 * виглядає некоректним», which are the only thing that says which field to fix.
 */
function parseDishInput<T>(schema: Validator<T>, payload: unknown): T {
  const result = schema.safeParse(payload);
  if (result.success) return result.data;

  const issue = result.error.issues[0];
  throw new InvalidInputError(issue?.message ?? 'Некоректні дані страви');
}

export async function createDishAction(
  payload: DishFormPayload,
): Promise<ActionResult<{ readonly id: number }>> {
  return runAction(async () => {
    // Zod validates shape; the service resolves ingredient names and enforces
    // catalogue integrity. Neither job belongs to the form.
    const input = parseDishInput(createDishSchema, payload);
    const created = await createDish(input);

    revalidatePath('/dishes');
    revalidatePath('/');

    return { id: created.dish.id };
  });
}

export type UpdateDishPayload = DishFormPayload & { readonly id: number };

/**
 * Saves an edited dish.
 *
 * Deliberately a full replacement rather than a diff: the form holds the whole
 * dish, so sending everything means the service resolves the ingredient list as
 * one unit and the same "one bad name changes nothing" guarantee that creation
 * has applies to editing too. A partial patch would let a rejected ingredient
 * leave the scalar fields already saved.
 */
export async function updateDishAction(
  payload: UpdateDishPayload,
): Promise<ActionResult<{ readonly id: number }>> {
  return runAction(async () => {
    const input = parseDishInput(updateDishSchema, payload);
    const updated = await updateDish(input);

    revalidatePath(`/dishes/${updated.dish.id}`);
    revalidatePath('/dishes');
    // Kcal and the day's plan on the home page are derived from the dish.
    revalidatePath('/');

    return { id: updated.dish.id };
  });
}

function parseDishId(value: FormDataEntryValue | null): number {
  const id = Number(value);
  if (!Number.isInteger(id) || id <= 0) {
    throw new Error(`Expected a positive integer dish id, received '${value}'`);
  }
  return id;
}

/** Where a form mutation should land, and what it should say when it gets there. */
type FormOutcome = {
  readonly path: string;
  readonly params: Record<string, string>;
};

/**
 * Runs a form mutation and reports the outcome through the URL it lands on.
 *
 * Same shape as `ingredients/actions.ts`: a `<form action={…}>` needs no client
 * JavaScript, and a message in the query string survives the navigation and stays
 * linkable. `redirect()` signals by throwing, so it is called OUTSIDE the try —
 * inside, Next's own control-flow exception would be handled as a failure.
 */
async function reportOutcome(
  errorPath: string,
  operation: () => Promise<FormOutcome>,
): Promise<never> {
  let outcome: FormOutcome;

  try {
    outcome = await operation();
  } catch (error) {
    // A dish that vanished between render and submit is expected input, not a fault.
    if (!isServiceError(error)) throw error;
    outcome = { path: errorPath, params: { error: error.message } };
  }

  const query = new URLSearchParams(outcome.params);
  redirect(query.size > 0 ? `${outcome.path}?${query.toString()}` : outcome.path);
}

export async function setDishArchivedFormAction(formData: FormData): Promise<void> {
  const id = parseDishId(formData.get('id'));
  const isArchived = formData.get('isArchived') === '1';
  const path = `/dishes/${id}`;

  await reportOutcome(path, async () => {
    await setDishArchived(id, isArchived);
    revalidatePath(path);
    revalidatePath('/dishes');
    revalidatePath('/');

    // SPEC §5: an archived dish leaves generation but stays readable in old weeks,
    // so the person stays on the dish page and sees the new state.
    const params: Record<string, string> = isArchived
      ? { archived: '1' }
      : { restored: '1' };
    return { path, params };
  });
}

export async function deleteDishFormAction(formData: FormData): Promise<void> {
  const id = parseDishId(formData.get('id'));

  await reportOutcome(`/dishes/${id}`, async () => {
    const deleted = await deleteDish(id);
    // Every route is affected: the emptied menu slots change the week grid, the
    // shopping list and today's panel. Listing them one by one would rot.
    revalidatePath('/', 'layout');

    // The dish page no longer exists, so success has to land on the list.
    return { path: '/dishes', params: { deleted: deleted.name } };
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
  /*
   * WHOSE rating this is comes from the session, never from the form.
   *
   * The page only draws the score buttons for the signed-in person, so a hidden
   * `userId` field looked equivalent — but a form field is whatever the browser
   * sends, and a rating filed under the wrong name is not a cosmetic error: the
   * generator weights future menus by it, and there is no way to tell afterwards
   * that a preference was never actually held. Since this app now knows who is
   * asking, it should be the one to decide.
   */
  const user = await getCurrentUserOrFirst();
  if (user === null) {
    console.error('Rating rejected: nobody is signed in.');
    return;
  }

  const result = await rateDishAction(
    user.id,
    Number(formData.get('dishId')),
    Number(formData.get('score')),
  );

  if (!result.ok) {
    // Nothing to render into: a failed rating is a bug, not user error, since the
    // buttons can only submit values in range.
    console.error('Rating failed:', result.error);
  }
}
