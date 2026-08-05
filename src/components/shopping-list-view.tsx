'use client';

import { useOptimistic, useState, useTransition } from 'react';

import { toggleShoppingCheckAction } from '@/app/menu/actions';
import { Button } from '@/components/ui/button';
import type { ShoppingList } from '@/domain/shopping';
import { BASE_UNIT_LABELS, CATEGORY_LABELS, formatAmount } from '@/lib/labels';
import { cn } from '@/lib/utils';

/**
 * The shopping list, read in a shop (SPEC §6, §7).
 *
 * Three requirements shape this component:
 *
 * - **Checkbox state is shared.** Two people shop separately and see each other's
 *   progress, so a tick is persisted rather than local. Toggles are optimistic
 *   because waiting for a round-trip in a supermarket aisle is unusable.
 * - **Copy as text.** For pasting into any messenger, formatted server-side by the
 *   domain so the bot produces identical output in M5.
 * - **Which dishes need this.** When something is out of stock, the useful question
 *   is immediately "which dish is now at risk".
 */

type ShoppingListViewProps = {
  readonly menuId: number;
  readonly list: ShoppingList;
  readonly checkedIngredientIds: readonly number[];
  /** Pre-rendered by the domain formatter, ready for the clipboard. */
  readonly copyText: string;
  /** The retailer view (SPEC §11): markdown with checkboxes and search links. */
  readonly markdownText: string;
};

export function ShoppingListView({
  menuId,
  list,
  checkedIngredientIds,
  copyText,
  markdownText,
}: ShoppingListViewProps) {
  const [, startTransition] = useTransition();
  const [checked, setChecked] = useState<ReadonlySet<number>>(
    new Set(checkedIngredientIds),
  );
  const [optimisticChecked, applyOptimistic] = useOptimistic(
    checked,
    (current: ReadonlySet<number>, change: { id: number; isChecked: boolean }) => {
      const next = new Set(current);
      if (change.isChecked) next.add(change.id);
      else next.delete(change.id);
      return next;
    },
  );
  const [copied, setCopied] = useState<'plain' | 'markdown' | null>(null);

  function toggle(ingredientId: number, isChecked: boolean): void {
    startTransition(async () => {
      applyOptimistic({ id: ingredientId, isChecked });
      const result = await toggleShoppingCheckAction(menuId, ingredientId, isChecked);

      if (result.ok) {
        setChecked((current) => {
          const next = new Set(current);
          if (isChecked) next.add(ingredientId);
          else next.delete(ingredientId);
          return next;
        });
      }
    });
  }

  async function copy(which: 'plain' | 'markdown'): Promise<void> {
    try {
      await navigator.clipboard.writeText(which === 'plain' ? copyText : markdownText);
      setCopied(which);
      setTimeout(() => setCopied(null), 2000);
    } catch {
      // Clipboard access can be denied; the list itself stays readable regardless.
      setCopied(null);
    }
  }

  const buyLines = list.buy.flatMap((group) => group.lines);
  const doneCount = buyLines.filter((line) => optimisticChecked.has(line.ingredient.id))
    .length;

  const renderGroup = (
    group: ShoppingList['buy'][number],
    isPantry: boolean,
  ) => (
    <section key={`${isPantry ? 'pantry' : 'buy'}-${group.category}`} className="flex flex-col gap-2">
      <h3 className="font-display text-sm font-medium text-muted-foreground">
        {CATEGORY_LABELS[group.category]}
      </h3>

      <ul className="flex flex-col divide-y divide-border rounded-lg border border-border">
        {group.lines.map((line) => {
          const isChecked = optimisticChecked.has(line.ingredient.id);

          return (
            <li key={`${line.ingredient.id}-${line.unit}`}>
              {/* Large tap target and high contrast: this is read one-handed in
                  bright supermarket lighting. */}
              {/* A ticked row is de-emphasised with colour and a strike, not with
                  blanket opacity: opacity drags the text below AA and would hide
                  the row from the contrast audit rather than fix it. */}
              <label className="flex min-h-14 cursor-pointer items-center gap-3 px-4 py-3">
                <input
                  type="checkbox"
                  checked={isChecked}
                  onChange={(event) => toggle(line.ingredient.id, event.target.checked)}
                  className="size-6 shrink-0 accent-primary"
                />

                <span className="flex flex-1 flex-col">
                  <span
                    className={cn(
                      'font-medium',
                      isChecked && 'text-muted-foreground line-through',
                    )}
                  >
                    {line.ingredient.canonicalName}
                  </span>
                  {line.packs !== null && (
                    <span className="text-xs text-muted-foreground">
                      потрібно {formatAmount(line.amount)}{' '}
                      {BASE_UNIT_LABELS[line.unit]}, залишиться{' '}
                      {formatAmount(line.packs.leftoverInBaseUnit)}{' '}
                      {BASE_UNIT_LABELS[line.unit]}
                    </span>
                  )}
                </span>

                <span
                  className={cn(
                    'shrink-0 text-right text-base font-semibold tabular-nums',
                    isChecked && 'text-muted-foreground',
                  )}
                >
                  {line.packs === null
                    ? `${formatAmount(line.amount)} ${BASE_UNIT_LABELS[line.unit]}`
                    : `${line.packs.count} × ${line.packs.label}`}
                </span>
              </label>

              <details className="px-4 pb-3">
                <summary className="cursor-pointer text-xs text-muted-foreground">
                  Для яких страв
                </summary>
                <ul className="mt-1 flex flex-col gap-0.5 text-xs text-muted-foreground">
                  {line.usedBy.map((usage, index) => (
                    <li key={`${usage.dishId}-${usage.date}-${index}`}>
                      {usage.dishName} — {formatAmount(usage.amount)} {usage.unit}
                    </li>
                  ))}
                </ul>
              </details>
            </li>
          );
        })}
      </ul>
    </section>
  );

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-muted-foreground">
          Куплено {doneCount} з {buyLines.length}
        </p>
        <div className="flex flex-wrap gap-2">
          <Button
            type="button"
            variant="secondary"
            size="sm"
            onClick={() => void copy('plain')}
          >
            {copied === 'plain' ? 'Скопійовано' : 'Як текст'}
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => void copy('markdown')}
          >
            {copied === 'markdown' ? 'Скопійовано' : 'З посиланнями'}
          </Button>
        </div>
      </div>

      {buyLines.length === 0 ? (
        <p className="rounded-lg border border-dashed border-border p-6 text-center text-sm text-muted-foreground">
          Купувати нічого не потрібно — усе вже є вдома.
        </p>
      ) : (
        <div className="flex flex-col gap-5">
          <h2 className="font-display text-lg font-medium">Купити</h2>
          {list.buy.map((group) => renderGroup(group, false))}
        </div>
      )}

      {list.pantry.length > 0 && (
        <div className="flex flex-col gap-5">
          <div>
            <h2 className="font-display text-lg font-medium">Перевірити вдома</h2>
            <p className="text-sm text-muted-foreground">
              Зазвичай це вже є — але краще глянути перед виходом.
            </p>
          </div>
          {list.pantry.map((group) => renderGroup(group, true))}
        </div>
      )}
    </div>
  );
}
