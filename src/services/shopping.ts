import { and, eq } from 'drizzle-orm';

import { getDb } from '@/db/client';
import { packSizes, shoppingChecks } from '@/db/schema';
import { slotKey } from '@/domain/generator/types';
import { buildShoppingList, type ShoppingList, type ShoppingSlot } from '@/domain/shopping';
import type { PackSize } from '@/domain/types';
import { getMenuById, type MenuWithTotals } from './menus';
import { InvalidInputError } from './errors';

/**
 * Shopping list assembly and checkbox state.
 *
 * The aggregation itself is a pure domain function; this module supplies it with
 * the menu and the pack sizes, and keeps the checkbox state that lets two people
 * shop separately and see each other's progress (SPEC §6).
 */

export type MenuShoppingList = {
  readonly menu: MenuWithTotals;
  readonly list: ShoppingList;
  /** Ingredient ids already ticked off. */
  readonly checkedIngredientIds: ReadonlySet<number>;
};

async function loadPackSizes(): Promise<ReadonlyMap<number, readonly PackSize[]>> {
  const db = await getDb();
  const rows = await db.select().from(packSizes);

  const grouped = new Map<number, PackSize[]>();
  for (const row of rows) {
    const existing = grouped.get(row.ingredientId);
    if (existing === undefined) grouped.set(row.ingredientId, [row]);
    else existing.push(row);
  }
  return grouped;
}

async function loadChecks(menuId: number): Promise<ReadonlySet<number>> {
  const db = await getDb();
  const rows = await db
    .select()
    .from(shoppingChecks)
    .where(eq(shoppingChecks.menuId, menuId));

  return new Set(rows.filter((row) => row.isChecked).map((row) => row.ingredientId));
}

export async function getShoppingList(menuId: number): Promise<MenuShoppingList> {
  const menu = await getMenuById(menuId);
  if (menu === null) throw new InvalidInputError(`Меню #${menuId} не знайдено`);

  const [packSizesByIngredientId, checkedIngredientIds] = await Promise.all([
    loadPackSizes(),
    loadChecks(menuId),
  ]);

  const slots: readonly ShoppingSlot[] = menu.slots.map((slot) => ({
    key: slotKey(slot.date, slot.mealType),
    date: slot.date,
    servings: slot.servings,
    // The single most important line in this file: a covered slot buys nothing.
    isCovered: slot.coveredBySlotId !== null,
    dish: slot.dish,
  }));

  return {
    menu,
    list: buildShoppingList({ slots, packSizesByIngredientId }),
    checkedIngredientIds,
  };
}

export async function setShoppingCheck(
  menuId: number,
  ingredientId: number,
  isChecked: boolean,
): Promise<void> {
  const db = await getDb();

  await db
    .insert(shoppingChecks)
    .values({ menuId, ingredientId, isChecked })
    .onConflictDoUpdate({
      target: [shoppingChecks.menuId, shoppingChecks.ingredientId],
      set: { isChecked },
    });
}

/** Clears every tick — for starting a fresh shopping trip on the same menu. */
export async function clearShoppingChecks(menuId: number): Promise<void> {
  const db = await getDb();
  await db.delete(shoppingChecks).where(eq(shoppingChecks.menuId, menuId));
}

export async function isIngredientChecked(
  menuId: number,
  ingredientId: number,
): Promise<boolean> {
  const db = await getDb();
  const [row] = await db
    .select()
    .from(shoppingChecks)
    .where(
      and(
        eq(shoppingChecks.menuId, menuId),
        eq(shoppingChecks.ingredientId, ingredientId),
      ),
    )
    .limit(1);

  return row?.isChecked ?? false;
}
