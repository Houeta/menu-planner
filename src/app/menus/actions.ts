'use server';

import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';

import { runAction, type ActionResult } from '@/lib/action-result';
import { isServiceError } from '@/services/errors';
import {
  applyTemplateToWeek,
  deleteMenuTemplate,
  renameMenuTemplate,
  saveMenuAsTemplate,
} from '@/services/menu-templates';

/**
 * Saved-menu mutations.
 *
 * Everything on `/menus` is a plain `<form action={…}>`, the pattern
 * `app/ingredients/actions.ts` established: applying, renaming and deleting all work
 * without JavaScript, and the outcome comes back in the query string so it survives
 * the navigation.
 *
 * Applying is the one that redirects somewhere else — to the week itself. Restoring
 * a menu and then staying on a list of menus would leave the person to go and check;
 * the restored week IS the confirmation.
 *
 * `saveMenuAsTemplateAction` is the other exception. It is awaited by a client
 * component in the week-page header, which has to report failure next to the name
 * field rather than navigate away, so it returns an `ActionResult`.
 */

const MENUS_PATH = '/menus';
const WEEK_PATH = '/';

function parseId(value: FormDataEntryValue | null, field: string): number {
  const id = Number(value);
  if (!Number.isInteger(id) || id <= 0) {
    throw new Error(`Expected a positive integer id in '${field}', received '${value}'`);
  }
  return id;
}

/**
 * Runs a mutation and redirects to report it.
 *
 * The redirect happens OUTSIDE the try block on purpose: `redirect()` signals by
 * throwing, so calling it inside would route Next's own control-flow exception
 * through the error handler.
 */
async function reportOutcome(
  successPath: string,
  operation: () => Promise<void>,
): Promise<never> {
  let destination = successPath;

  try {
    await operation();
  } catch (error) {
    // A refused apply or rename is expected input, not a fault: an empty name, or a
    // template deleted in the other tab, both land here with a sentence worth showing.
    if (!isServiceError(error)) throw error;
    destination = `${MENUS_PATH}?error=${encodeURIComponent(error.message)}`;
  }

  redirect(destination);
}

export async function applyTemplateFormAction(formData: FormData): Promise<void> {
  const templateId = parseId(formData.get('templateId'), 'templateId');
  const weekStart = String(formData.get('weekStart') ?? '');

  await reportOutcome(WEEK_PATH, async () => {
    const menu = await applyTemplateToWeek(templateId, weekStart);

    revalidatePath(WEEK_PATH);
    revalidatePath(MENUS_PATH);
    // The shopping list is derived from the week that was just replaced.
    revalidatePath(`/menu/${menu.id}/shopping`);
  });
}

export async function renameTemplateFormAction(formData: FormData): Promise<void> {
  const id = parseId(formData.get('id'), 'id');
  const name = String(formData.get('name') ?? '');

  await reportOutcome(`${MENUS_PATH}?renamed=1`, async () => {
    await renameMenuTemplate(id, name);
    revalidatePath(MENUS_PATH);
  });
}

export async function deleteTemplateFormAction(formData: FormData): Promise<void> {
  const id = parseId(formData.get('id'), 'id');

  await reportOutcome(`${MENUS_PATH}?deleted=1`, async () => {
    await deleteMenuTemplate(id);
    revalidatePath(MENUS_PATH);
  });
}

export async function saveMenuAsTemplateAction(
  menuId: number,
  name: string,
): Promise<ActionResult<{ readonly id: number; readonly name: string }>> {
  return runAction(async () => {
    const template = await saveMenuAsTemplate(menuId, name, 'saved');
    revalidatePath(MENUS_PATH);

    return { id: template.id, name: template.name };
  });
}
