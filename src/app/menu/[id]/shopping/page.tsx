import type { Metadata } from 'next';
import { notFound } from 'next/navigation';

import { BackLink } from '@/components/back-link';
import { ShoppingListView } from '@/components/shopping-list-view';
import { formatShoppingListAsText } from '@/domain/shopping';
import {
  BASE_UNIT_LABELS,
  CATEGORY_LABELS,
  formatWeekRange,
  formatWeekTitle,
  pluralizePositions,
} from '@/lib/labels';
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
    heading: `Список покупок — ${formatWeekTitle(menu.weekStart)}`,
  }).buildCart(toShoppingItems(list));

  return (
    <main className="mx-auto flex w-full max-w-3xl flex-col gap-5 px-4 py-6 pb-24 sm:pb-6">
      <header className="flex flex-col gap-2">
        <BackLink href="/">Тиждень</BackLink>
        <h1 className="font-display text-2xl font-bold tracking-tight">Список покупок</h1>
        {/* The week as a span of real dates: "тиждень з 3-го" left the reader to work
            out the month, and the position count was stuck in one plural form. */}
        <p className="text-sm text-muted-foreground">
          {formatWeekRange(menu.weekStart)} · {pluralizePositions(list.lineCount)}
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
