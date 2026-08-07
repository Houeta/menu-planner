'use server';

import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';

import { isBaseUnit, isCategory, type BaseUnit, type Category } from '@/domain/types';
import { runAction, type ActionResult } from '@/lib/action-result';
import {
  createIngredientSchema,
  ingredientNameSchema,
  updateIngredientSchema,
} from '@/schemas/ingredient';
import { InvalidInputError, isServiceError } from '@/services/errors';
import {
  addIngredientAlias,
  createIngredient,
  deleteIngredient,
  mergeIngredients,
  removeIngredientAlias,
  renameIngredient,
  updateIngredient,
} from '@/services/ingredients';

/**
 * Ingredient catalogue mutations, driven by plain HTML forms.
 *
 * These are `<form action={…}>` handlers rather than client-side calls, so merge,
 * delete and editing all work without JavaScript. Results are reported by
 * redirecting back with a message in the query string — the outcome survives the
 * navigation and stays linkable, which is what a `<form>` submission naturally
 * gives you.
 *
 * Creation is the one exception (`createIngredientAction`): a near-duplicate has to
 * be shown and confirmed without losing the half-typed form, so it returns an
 * `ActionResult` to a client component instead.
 */

const INGREDIENTS_PATH = '/ingredients';

/** Ukrainian names for the fields a shared Zod schema reports in English. */
const FIELD_LABELS: Readonly<Record<string, string>> = {
  canonicalName: 'назва',
  category: 'категорія',
  kcalPer100: 'калорійність',
  densityGPerMl: 'щільність',
  avgWeightG: 'вага однієї штуки',
  shelfLifeDays: 'термін придатності',
};

type ValidationIssue = {
  readonly path: readonly PropertyKey[];
  readonly message: string;
};

type ParseOutcome<T> =
  | { readonly success: true; readonly data: T }
  | {
      readonly success: false;
      readonly error: { readonly issues: readonly ValidationIssue[] };
    };

type Validator<T> = {
  readonly safeParse: (value: unknown) => ParseOutcome<T>;
};

/**
 * Validates with a shared schema and reports failure the way the services do.
 *
 * A raw Zod throw would sail past `reportOutcome`, which only translates
 * `ServiceError`, so a mistyped calorie figure would render a crash page instead of
 * a sentence. Field-level issues are re-worded in Ukrainian because the schema's
 * range messages are Zod's own English defaults; a bare `ingredientNameSchema` has
 * no path, so its Ukrainian message passes through untouched.
 */
function parseWith<T>(schema: Validator<T>, value: unknown): T {
  const result = schema.safeParse(value);
  if (result.success) return result.data;

  const issue = result.error.issues[0];
  if (issue === undefined) throw new InvalidInputError('Некоректні дані');

  const label = FIELD_LABELS[String(issue.path[0] ?? '')];
  throw new InvalidInputError(
    label === undefined ? issue.message : `Некоректне значення поля «${label}»`,
  );
}

function parseId(value: FormDataEntryValue | null, field: string): number {
  const id = Number(value);
  if (!Number.isInteger(id) || id <= 0) {
    throw new Error(`Expected a positive integer id in '${field}', received '${value}'`);
  }
  return id;
}

function parseName(value: FormDataEntryValue | string | null): string {
  return parseWith(ingredientNameSchema, String(value ?? ''));
}

/**
 * Parses a numeric form field; empty means "unknown", which is not zero.
 *
 * The invariant the whole catalogue rests on (SPEC §3): an ingredient with no
 * calorie figure must stay visibly unknown. Substituting `0` here would quietly
 * drag every day total that includes it towards zero, with nothing to notice.
 */
function optionalNumber(
  value: FormDataEntryValue | string | null,
  field: string,
): number | null {
  const trimmed = String(value ?? '').trim();
  if (trimmed.length === 0) return null;

  const parsed = Number(trimmed.replace(',', '.'));
  if (!Number.isFinite(parsed)) {
    throw new InvalidInputError(`«${trimmed}» не схоже на число (${field})`);
  }
  return parsed;
}

function parseCategory(value: FormDataEntryValue | string | null): Category {
  const raw = String(value ?? '');
  if (!isCategory(raw)) throw new InvalidInputError('Некоректна категорія');
  return raw;
}

function parseBaseUnit(value: string): BaseUnit {
  if (!isBaseUnit(value)) throw new InvalidInputError('Некоректна одиниця обліку');
  return value;
}

function backWith(params: Record<string, string>, rowId?: number): never {
  const query = new URLSearchParams(params);
  // Must match the row `id` rendered by app/ingredients/page.tsx: the catalogue is
  // long, and landing at the top after every save means hunting for the row again.
  const anchor = rowId === undefined ? '' : `#ingredient-${rowId}`;
  redirect(`${INGREDIENTS_PATH}?${query.toString()}${anchor}`);
}

/**
 * Runs a mutation and reduces it to redirect parameters.
 *
 * The redirect happens OUTSIDE the try block on purpose: `redirect()` signals by
 * throwing, so calling it inside would route Next's own control-flow exception
 * through the error handler.
 *
 * `rowId` marks which row the outcome belongs to. A refused edit comes back with
 * its own form reopened and scrolled into view, next to the field that caused it.
 */
async function reportOutcome(
  operation: () => Promise<Record<string, string>>,
  rowId?: number,
): Promise<never> {
  let outcome: Record<string, string>;

  try {
    outcome = await operation();
  } catch (error) {
    // A refused merge, delete or rename is expected input, not a fault: mismatched
    // base units, unreconcilable amounts, "still used by a dish" and "that name is
    // already taken" all land here with an explanation worth showing.
    if (!isServiceError(error)) throw error;
    outcome =
      rowId === undefined
        ? { error: error.message }
        : { error: error.message, edit: String(rowId) };
  }

  backWith(outcome, rowId);
}

export async function mergeIngredientsFormAction(formData: FormData): Promise<void> {
  const fromId = parseId(formData.get('fromId'), 'fromId');
  const intoId = parseId(formData.get('intoId'), 'intoId');

  await reportOutcome(async () => {
    const merged = await mergeIngredients(fromId, intoId);
    revalidatePath(INGREDIENTS_PATH);
    revalidatePath('/dishes');
    return { merged: merged.canonicalName };
  });
}

export async function deleteIngredientFormAction(formData: FormData): Promise<void> {
  const id = parseId(formData.get('id'), 'id');

  await reportOutcome(async () => {
    // SPEC §3: deletion is refused while any dish uses the ingredient. The error
    // names those dishes, which is exactly what the person needs to see.
    await deleteIngredient(id);
    revalidatePath(INGREDIENTS_PATH);
    return { deleted: '1' };
  });
}

/**
 * Saves one row of the catalogue.
 *
 * Everything is validated before anything is written, so a rejected calorie figure
 * cannot leave the ingredient half-renamed. `baseUnit` is absent by design — see
 * `updateIngredientSchema`: changing it would reinterpret every recipe amount
 * already recorded against this ingredient.
 */
export async function updateIngredientFormAction(formData: FormData): Promise<void> {
  const id = parseId(formData.get('id'), 'id');

  await reportOutcome(async () => {
    const canonicalName = parseName(formData.get('canonicalName'));
    const patch = parseWith(updateIngredientSchema, {
      category: parseCategory(formData.get('category')),
      kcalPer100: optionalNumber(formData.get('kcalPer100'), 'калорійність'),
      densityGPerMl: optionalNumber(formData.get('densityGPerMl'), 'щільність'),
      avgWeightG: optionalNumber(formData.get('avgWeightG'), 'вага однієї штуки'),
      shelfLifeDays: optionalNumber(formData.get('shelfLifeDays'), 'термін придатності'),
      // An unchecked checkbox sends nothing at all; absence means `false` here
      // because this form always posts every field.
      isPantryStaple: formData.get('isPantryStaple') !== null,
    });

    // Renaming goes through its own service call: the name is the one field that
    // can collide with another ingredient, and that check lives in services/.
    await renameIngredient(id, canonicalName);
    await updateIngredient(id, patch);

    revalidatePath(INGREDIENTS_PATH);
    revalidatePath('/dishes');
    return { saved: String(id) };
  }, id);
}

export async function addIngredientAliasFormAction(formData: FormData): Promise<void> {
  const id = parseId(formData.get('id'), 'id');

  await reportOutcome(async () => {
    await addIngredientAlias(id, parseName(formData.get('alias')));
    revalidatePath(INGREDIENTS_PATH);
    // Aliases are edited in bursts, so the editor stays open afterwards.
    return { saved: String(id), edit: String(id) };
  }, id);
}

export async function removeIngredientAliasFormAction(formData: FormData): Promise<void> {
  const id = parseId(formData.get('id'), 'id');
  const alias = String(formData.get('alias') ?? '');

  await reportOutcome(async () => {
    await removeIngredientAlias(id, alias);
    revalidatePath(INGREDIENTS_PATH);
    return { saved: String(id), edit: String(id) };
  }, id);
}

export type NewIngredientFields = {
  readonly canonicalName: string;
  readonly baseUnit: string;
  readonly category: string;
  readonly kcalPer100: string;
  readonly avgWeightG: string;
  readonly isPantryStaple: boolean;
  readonly confirmNew: boolean;
};

export type CreatedIngredient = {
  readonly id: number;
  readonly canonicalName: string;
};

/**
 * Adds a product to the catalogue directly, without going through a dish.
 *
 * Returns an `ActionResult` rather than redirecting: the service refuses a
 * near-duplicate until `confirmNew` says otherwise (SPEC §8), and the suggestions
 * that come back have to be shown next to the still-filled form. A redirect would
 * throw that form away and make the person retype it in order to disagree.
 */
export async function createIngredientAction(
  fields: NewIngredientFields,
): Promise<ActionResult<CreatedIngredient>> {
  return runAction(async () => {
    const input = parseWith(createIngredientSchema, {
      canonicalName: parseName(fields.canonicalName),
      baseUnit: parseBaseUnit(fields.baseUnit),
      category: parseCategory(fields.category),
      kcalPer100: optionalNumber(fields.kcalPer100, 'калорійність'),
      avgWeightG: optionalNumber(fields.avgWeightG, 'вага однієї штуки'),
      isPantryStaple: fields.isPantryStaple,
      confirmNew: fields.confirmNew,
    });

    const created = await createIngredient(input);
    revalidatePath(INGREDIENTS_PATH);

    return { id: created.id, canonicalName: created.canonicalName };
  });
}
