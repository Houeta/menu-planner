'use server';

import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';

import { isServiceError } from '@/services/errors';
import { deleteIngredient, mergeIngredients } from '@/services/ingredients';

/**
 * Ingredient catalogue mutations, driven by plain HTML forms.
 *
 * These are `<form action={…}>` handlers rather than client-side calls, so merge
 * and delete work without JavaScript. Results are reported by redirecting back
 * with a message in the query string — the outcome survives the navigation and
 * stays linkable, which is what a `<form>` submission naturally gives you.
 */

const INGREDIENTS_PATH = '/ingredients';

function parseId(value: FormDataEntryValue | null, field: string): number {
  const id = Number(value);
  if (!Number.isInteger(id) || id <= 0) {
    throw new Error(`Expected a positive integer id in '${field}', received '${value}'`);
  }
  return id;
}

function backWith(params: Record<string, string>): never {
  const query = new URLSearchParams(params);
  redirect(`${INGREDIENTS_PATH}?${query.toString()}`);
}

/**
 * Runs a mutation and reduces it to redirect parameters.
 *
 * The redirect happens OUTSIDE the try block on purpose: `redirect()` signals by
 * throwing, so calling it inside would route Next's own control-flow exception
 * through the error handler.
 */
async function reportOutcome(
  operation: () => Promise<Record<string, string>>,
): Promise<never> {
  let outcome: Record<string, string>;

  try {
    outcome = await operation();
  } catch (error) {
    // A refused merge or delete is expected input, not a fault: mismatched base
    // units, unreconcilable amounts and "still used by a dish" all land here with
    // an explanation worth showing.
    if (!isServiceError(error)) throw error;
    outcome = { error: error.message };
  }

  backWith(outcome);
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
