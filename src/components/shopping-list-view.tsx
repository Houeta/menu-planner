'use client';

import { Check } from 'lucide-react';
import { useOptimistic, useState, useTransition } from 'react';

import { toggleShoppingCheckAction } from '@/app/menu/actions';
import { CopyButton } from '@/components/copy-button';
import type { ShoppingGroup, ShoppingLine, ShoppingList } from '@/domain/shopping';
import { BASE_UNIT_LABELS, CATEGORY_LABELS, formatAmount } from '@/lib/labels';
import { cn } from '@/lib/utils';

/**
 * The shopping list, read in a shop (SPEC §6, §7).
 *
 * Four requirements shape this component:
 *
 * - **Checkbox state is shared.** Two people shop separately and see each other's
 *   progress, so a tick is persisted rather than local. Toggles are optimistic
 *   because waiting for a round-trip in a supermarket aisle is unusable.
 * - **Both sections are counted.** "Перевірити вдома" is ticked through the same
 *   action as "Купити" but used to be tallied nowhere, so the single figure on
 *   screen silently ignored half the work already done.
 * - **Copy as text.** For pasting into any messenger, formatted server-side by the
 *   domain so the bot produces identical output in M5. The copying itself lives in
 *   `CopyButton`, which keeps working on a page served over plain http — the reason
 *   both buttons here used to do nothing at all.
 * - **Which dishes need this.** When something is out of stock, the useful question
 *   is immediately "which dish is now at risk".
 */

type ToggleHandler = (ingredientId: number, isChecked: boolean) => void;

function countChecked(
  lines: readonly ShoppingLine[],
  checked: ReadonlySet<number>,
): number {
  return lines.filter((line) => checked.has(line.ingredient.id)).length;
}

/**
 * One "X з Y" tally, drawn as a pill.
 *
 * Two of these now sit side by side, so they have to be told apart at arm's length
 * under shop lighting: the label carries the meaning, and a finished tally flips to
 * the primary colour with a tick — readable before a single digit is.
 */
function ProgressPill({
  label,
  done,
  total,
}: {
  readonly label: string;
  readonly done: number;
  readonly total: number;
}) {
  const isComplete = done === total;

  return (
    <span
      className={cn(
        'pill inline-flex items-center gap-1.5 border px-3 py-1.5 text-sm',
        isComplete
          ? 'border-primary/40 bg-primary/10 text-foreground'
          : 'border-border bg-card text-muted-foreground',
      )}
    >
      {isComplete && <Check aria-hidden="true" size={14} className="text-primary" />}
      {/* The explicit space is not decorative: without it the pill's text content
          is "Куплено0 з 5", which is what a screen reader announces. A whitespace-
          only text node between flex items is dropped from layout, so the gap
          utility still does the visual spacing and nothing moves. */}
      <span>{label}</span>{' '}
      <span className="font-semibold tabular-nums text-foreground">
        {done} з {total}
      </span>
    </span>
  );
}

function ShoppingRow({
  line,
  isChecked,
  onToggle,
}: {
  readonly line: ShoppingLine;
  readonly isChecked: boolean;
  readonly onToggle: ToggleHandler;
}) {
  return (
    <li>
      {/* Large tap target and high contrast: this is read one-handed in
          bright supermarket lighting. */}
      {/* A ticked row is de-emphasised with colour and a strike, not with
          blanket opacity: opacity drags the text below AA and would hide
          the row from the contrast audit rather than fix it. */}
      <label className="flex min-h-14 cursor-pointer items-center gap-3 px-4 py-3">
        <input
          type="checkbox"
          checked={isChecked}
          onChange={(event) => onToggle(line.ingredient.id, event.target.checked)}
          className="size-6 shrink-0 accent-primary"
        />

        <span className="flex flex-1 flex-col">
          <span
            className={cn('font-medium', isChecked && 'text-muted-foreground line-through')}
          >
            {line.ingredient.canonicalName}
          </span>
          {line.packs !== null && (
            <span className="text-xs text-muted-foreground">
              потрібно {formatAmount(line.amount)} {BASE_UNIT_LABELS[line.unit]},
              залишиться {formatAmount(line.packs.leftoverInBaseUnit)}{' '}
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
}

function CategorySection({
  group,
  checked,
  onToggle,
}: {
  readonly group: ShoppingGroup;
  readonly checked: ReadonlySet<number>;
  readonly onToggle: ToggleHandler;
}) {
  const done = countChecked(group.lines, checked);
  // A finished aisle should be skippable at a glance, not re-read line by line.
  const isDone = group.lines.length > 0 && done === group.lines.length;

  return (
    <section className="flex flex-col gap-2">
      <h3
        className={cn(
          'font-display flex items-center gap-1.5 text-sm font-medium',
          isDone ? 'text-primary' : 'text-muted-foreground',
        )}
      >
        {isDone && <Check aria-hidden="true" size={14} className="shrink-0" />}
        {CATEGORY_LABELS[group.category]}{' '}
        <span className="ml-auto text-xs tabular-nums">
          {done}/{group.lines.length}
        </span>
      </h3>

      <ul className="flex flex-col divide-y divide-border rounded-lg border border-border">
        {group.lines.map((line) => (
          <ShoppingRow
            key={`${line.ingredient.id}-${line.unit}`}
            line={line}
            isChecked={checked.has(line.ingredient.id)}
            onToggle={onToggle}
          />
        ))}
      </ul>
    </section>
  );
}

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
  const [saveError, setSaveError] = useState<string | null>(null);
  const [optimisticChecked, applyOptimistic] = useOptimistic(
    checked,
    (current: ReadonlySet<number>, change: { id: number; isChecked: boolean }) => {
      const next = new Set(current);
      if (change.isChecked) next.add(change.id);
      else next.delete(change.id);
      return next;
    },
  );

  /**
   * A tick that did not save must SAY so.
   *
   * `runAction` converts a server-side failure into `{ ok: false }` rather than
   * throwing, so the old `if (result.ok)` skipped the commit silently: React then
   * dropped the optimistic set and the box un-ticked itself, in a shop, on bad
   * signal, with nothing on screen to explain it. That is indistinguishable from a
   * mis-tap — and it is how something gets bought twice.
   */
  function toggle(ingredientId: number, isChecked: boolean): void {
    startTransition(async () => {
      applyOptimistic({ id: ingredientId, isChecked });
      const result = await toggleShoppingCheckAction(menuId, ingredientId, isChecked);

      if (!result.ok) {
        setSaveError(result.error.message);
        return;
      }

      setSaveError(null);
      setChecked((current) => {
        const next = new Set(current);
        if (isChecked) next.add(ingredientId);
        else next.delete(ingredientId);
        return next;
      });
    });
  }

  const buyLines = list.buy.flatMap((group) => group.lines);
  const pantryLines = list.pantry.flatMap((group) => group.lines);

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-3">
        {/* Both tallies, because both sets of ticks are real work — and each one
            only appears when the section it counts does. */}
        <div className="flex flex-wrap items-center gap-2">
          {buyLines.length > 0 && (
            <ProgressPill
              label="Куплено"
              done={countChecked(buyLines, optimisticChecked)}
              total={buyLines.length}
            />
          )}
          {pantryLines.length > 0 && (
            <ProgressPill
              label="Перевірено"
              done={countChecked(pantryLines, optimisticChecked)}
              total={pantryLines.length}
            />
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <CopyButton text={copyText} variant="secondary" size="sm">
            Як текст
          </CopyButton>
          <CopyButton text={markdownText} variant="outline" size="sm">
            З посиланнями
          </CopyButton>
        </div>

        {saveError !== null && (
          <p
            role="alert"
            className="rounded-md bg-destructive/10 px-3 py-2 text-sm text-destructive"
          >
            Позначку не збережено: {saveError} Спробуйте ще раз.
          </p>
        )}
      </div>

      {buyLines.length === 0 ? (
        <p className="rounded-lg border border-dashed border-border p-6 text-center text-sm text-muted-foreground">
          Купувати нічого не потрібно — усе вже є вдома.
        </p>
      ) : (
        <div className="flex flex-col gap-5">
          <h2 className="font-display text-lg font-medium">Купити</h2>
          {list.buy.map((group) => (
            <CategorySection
              key={`buy-${group.category}`}
              group={group}
              checked={optimisticChecked}
              onToggle={toggle}
            />
          ))}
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
          {list.pantry.map((group) => (
            <CategorySection
              key={`pantry-${group.category}`}
              group={group}
              checked={optimisticChecked}
              onToggle={toggle}
            />
          ))}
        </div>
      )}
    </div>
  );
}
