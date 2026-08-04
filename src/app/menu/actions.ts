'use server';

import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';

import { consumedServings } from '@/domain/generator/leftovers';
import { computeDishKcal } from '@/domain/kcal';
import { isMealType } from '@/domain/types';
import { runAction, type ActionResult } from '@/lib/action-result';
import { listDishesForGenerator } from '@/services/dishes';
import { InvalidInputError, isServiceError } from '@/services/errors';
import {
  generateAndSaveMenu,
  previewMenu,
  replaceSlot,
  setSlotLocked,
} from '@/services/menus';
import { setShoppingCheck } from '@/services/shopping';

/**
 * Menu planning actions.
 *
 * Slot editing uses plain `<form>` submissions so "інший варіант" and the lock
 * toggle work without JavaScript — they are the buttons someone presses on a phone
 * while deciding what to cook. Generation is a client interaction because the
 * preview has to be held in memory before anything is saved.
 */

/** Preview seeds come from the client so a "regenerate" really differs. */
export type PreviewPayload = {
  readonly params: unknown;
  readonly seed: number;
};

export type PreviewSlotView = {
  readonly date: string;
  readonly mealType: string;
  readonly dishId: number | null;
  readonly dishName: string | null;
  readonly kcalPerServing: number | null;
  readonly servings: number;
  readonly isLeftover: boolean;
  readonly cookTimeMin: number | null;
};

export type PreviewView = {
  readonly slots: readonly PreviewSlotView[];
  readonly kcalByDate: readonly { readonly date: string; readonly total: number }[];
  readonly unfilled: readonly { readonly date: string; readonly mealType: string }[];
  readonly distinctIngredients: number;
  readonly coveredSlots: number;
  readonly seed: number;
};

/**
 * Generates a preview without saving.
 *
 * Nothing is written until the person accepts, so pressing "інший варіант" ten
 * times does not leave ten abandoned menus behind.
 */
export async function previewMenuAction(
  payload: PreviewPayload,
): Promise<ActionResult<PreviewView>> {
  return runAction(async () => {
    const { result } = await previewMenu(payload.params, payload.seed);

    const dishById = new Map<
      number,
      { readonly name: string; readonly kcal: number | null; readonly cookTimeMin: number }
    >();
    for (const dish of await listDishesForGenerator()) {
      dishById.set(dish.id, {
        name: dish.name,
        kcal: computeDishKcal(dish).perServing,
        cookTimeMin: dish.cookTimeMin,
      });
    }

    const totals = new Map<string, number>();
    for (const slot of result.slots) {
      const info = slot.dishId === null ? undefined : dishById.get(slot.dishId);
      const eaten = consumedServings(slot, result.slots);
      totals.set(slot.date, (totals.get(slot.date) ?? 0) + (info?.kcal ?? 0) * eaten);
    }

    return {
      slots: result.slots.map((slot) => {
        const info = slot.dishId === null ? undefined : dishById.get(slot.dishId);
        return {
          date: slot.date,
          mealType: slot.mealType,
          dishId: slot.dishId,
          dishName: info?.name ?? null,
          kcalPerServing: info?.kcal ?? null,
          servings: slot.servings,
          isLeftover: slot.coveredBySlotKey !== null,
          cookTimeMin: info?.cookTimeMin ?? null,
        };
      }),
      kcalByDate: [...totals.entries()].map(([date, total]) => ({
        date,
        total: Math.round(total),
      })),
      unfilled: result.unfilled.map((slot) => ({
        date: slot.date,
        mealType: slot.mealType,
      })),
      distinctIngredients: result.stats.distinctIngredients,
      coveredSlots: result.stats.coveredSlots,
      seed: payload.seed,
    };
  });
}

export async function saveMenuAction(
  payload: PreviewPayload,
): Promise<ActionResult<{ readonly id: number }>> {
  return runAction(async () => {
    const menu = await generateAndSaveMenu(payload.params, payload.seed);

    revalidatePath('/');
    revalidatePath(`/menu/${menu.id}/shopping`);

    return { id: menu.id };
  });
}

// --- Form-driven slot editing ---------------------------------------------

function readSlotForm(formData: FormData): {
  readonly menuId: number;
  readonly date: string;
  readonly mealType: 'breakfast' | 'lunch' | 'dinner';
} {
  const menuId = Number(formData.get('menuId'));
  const date = String(formData.get('date') ?? '');
  const mealType = String(formData.get('mealType') ?? '');

  if (!Number.isInteger(menuId) || menuId <= 0 || !isMealType(mealType)) {
    throw new InvalidInputError('Некоректний слот меню');
  }

  return { menuId, date, mealType };
}

/** Reports the outcome by redirecting, so it survives the form navigation. */
async function reportOutcome(operation: () => Promise<void>): Promise<never> {
  let query = '';

  try {
    await operation();
  } catch (error) {
    if (!isServiceError(error)) throw error;
    query = `?error=${encodeURIComponent(error.message)}`;
  }

  redirect(`/${query}`);
}

export async function replaceSlotFormAction(formData: FormData): Promise<void> {
  const slot = readSlotForm(formData);
  const rawDishId = formData.get('dishId');
  const dishId =
    rawDishId === null || String(rawDishId).length === 0 ? null : Number(rawDishId);
  // Varies the draw so "інший варіант" does not keep offering the same dish.
  const seed = Number(formData.get('seed') ?? 1);

  await reportOutcome(async () => {
    await replaceSlot(slot.menuId, slot.date, slot.mealType, dishId, seed);
    revalidatePath('/');
  });
}

export async function toggleSlotLockFormAction(formData: FormData): Promise<void> {
  const slot = readSlotForm(formData);
  const isLocked = String(formData.get('isLocked')) === 'true';

  await reportOutcome(async () => {
    await setSlotLocked(slot.menuId, slot.date, slot.mealType, isLocked);
    revalidatePath('/');
  });
}

export async function toggleShoppingCheckAction(
  menuId: number,
  ingredientId: number,
  isChecked: boolean,
): Promise<ActionResult<{ readonly isChecked: boolean }>> {
  return runAction(async () => {
    await setShoppingCheck(menuId, ingredientId, isChecked);
    return { isChecked };
  });
}
