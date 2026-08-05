import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';

import { ShoppingListView } from '@/components/shopping-list-view';
import { formatShoppingListAsText } from '@/domain/shopping';
import { BASE_UNIT_LABELS, CATEGORY_LABELS } from '@/lib/labels';
import { MarkdownRetailer, toShoppingItems } from '@/retailers';
import { isServiceError } from '@/services/errors';
import { getShoppingList } from '@/services/shopping';

export const metadata: Metadata = { title: 'Список покупок' };

type PageParams = Promise<{ readonly id: string }>;

export default async function ShoppingPage({ params }: { readonly params: PageParams }) {
  const { id } = await params;
  const menuId = Number(id);
  if (!Number.isInteger(menuId)) notFound();

  const data = await getShoppingList(menuId).catch((error: unknown) => {
    // A missing menu is a 404, not a 500.
    if (isServiceError(error)) return null;
    throw error;
  });
  if (data === null) notFound();

  const { menu, list, checkedIngredientIds } = data;

  // Formatted on the server by the domain function, so the Telegram bot in M5
  // sends byte-identical text.
  const copyText = formatShoppingListAsText(list, {
    buyHeading: 'Купити:',
    pantryHeading: 'Перевірити вдома:',
    categoryLabel: (category) => CATEGORY_LABELS[category],
    unitLabel: (unit) => BASE_UNIT_LABELS[unit],
  });

  /*
   * The retailer view (SPEC §11): markdown with tickable boxes and a search link per
   * item. Only the "buy" section crosses the retailer boundary — pantry staples are
   * checked at home, not bought every week.
   */
  const retailerCart = await new MarkdownRetailer({
    heading: `Список покупок — тиждень з ${Number(menu.weekStart.slice(8, 10))}-го`,
  }).buildCart(toShoppingItems(list));

  return (
    <main className="mx-auto flex w-full max-w-3xl flex-col gap-5 px-4 py-6 pb-24 sm:pb-6">
      <header className="flex flex-col gap-1">
        <Link href="/" className="text-sm text-muted-foreground hover:text-foreground">
          ← Тиждень
        </Link>
        <h1 className="font-display text-2xl font-bold tracking-tight">Список покупок</h1>
        <p className="text-sm text-muted-foreground">
          Тиждень з {Number(menu.weekStart.slice(8, 10))}-го · {list.lineCount} позицій
        </p>
      </header>

      <ShoppingListView
        menuId={menu.id}
        list={list}
        checkedIngredientIds={[...checkedIngredientIds]}
        copyText={copyText}
        markdownText={retailerCart.content}
      />
    </main>
  );
}
