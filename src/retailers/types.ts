import type { ShoppingList } from '@/domain/shopping';
import { categoryOrder, type Category } from '@/domain/types';

/**
 * The retailer boundary (SPEC §11).
 *
 * Deliberately a narrow value type rather than the domain's `ShoppingList`: an
 * implementation should not be able to reach back into menus, dishes or the database.
 * `src/architecture.test.ts` enforces the database half of that; the shape of this type
 * enforces the rest.
 */

export type ShoppingItem = {
  readonly ingredientId: number;
  readonly canonicalName: string;
  readonly amountInBaseUnit: number;
  readonly baseUnit: string;
  readonly packs?: { readonly count: number; readonly label: string };
  readonly category: string;
};

export type CartResult = {
  /**
   * `text` — a list to read or paste. `url` — a link that opens a prepared basket.
   * `partial` — a basket was built, but some items could not be matched.
   */
  readonly kind: 'text' | 'url' | 'partial';
  readonly content: string;
  /** Items the retailer could not resolve. Never silently dropped. */
  readonly unmatched?: readonly ShoppingItem[];
};

export interface Retailer {
  readonly id: string;
  buildCart(items: readonly ShoppingItem[]): Promise<CartResult>;
}

/**
 * Flattens a shopping list into retailer items.
 *
 * Only the "buy" section crosses this boundary — pantry staples are things to check at
 * home, and putting them in a basket would buy salt every week (SPEC §6).
 */
export function toShoppingItems(list: ShoppingList): readonly ShoppingItem[] {
  return list.buy
    .flatMap((group) =>
      group.lines.map((line) => ({
        ingredientId: line.ingredient.id,
        canonicalName: line.ingredient.canonicalName,
        amountInBaseUnit: line.amount,
        baseUnit: line.unit,
        ...(line.packs === null
          ? {}
          : { packs: { count: line.packs.count, label: line.packs.label } }),
        category: line.ingredient.category as Category,
      })),
    )
    .sort(
      (a, b) =>
        categoryOrder(a.category as Category) - categoryOrder(b.category as Category) ||
        a.canonicalName.localeCompare(b.canonicalName, 'uk'),
    );
}
