'use client';

import { useRouter } from 'next/navigation';
import { useState, useTransition } from 'react';

import { createIngredientAction } from '@/app/ingredients/actions';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { BASE_UNITS, CATEGORIES } from '@/domain/types';
import { BASE_UNIT_LABELS, CATEGORY_LABELS } from '@/lib/labels';

/**
 * Adds a product to the catalogue without going through a dish.
 *
 * The one client component on this page, and only because of the duplicate round
 * trip: the service refuses a near-duplicate and hands back the names it matched
 * (SPEC §8), and those have to appear beside the form the person already filled in.
 * A redirect would clear the fields and make disagreeing cost a retype — which is
 * how people end up creating the duplicate anyway.
 *
 * The confirmation is deliberately a second, separate act. `confirmNew` is never
 * sent on the first attempt, so the suggestions are always seen before they can be
 * dismissed.
 */

const FIELD_CLASS = 'flex flex-col gap-1 text-sm';
const SELECT_CLASS = 'h-11 rounded-md border border-input bg-transparent px-2 text-sm';

type Draft = {
  readonly canonicalName: string;
  readonly baseUnit: string;
  readonly category: string;
  readonly kcalPer100: string;
  readonly avgWeightG: string;
  readonly isPantryStaple: boolean;
  readonly confirmNew: boolean;
};

const EMPTY_DRAFT: Draft = {
  canonicalName: '',
  baseUnit: 'g',
  category: 'other',
  kcalPer100: '',
  avgWeightG: '',
  isPantryStaple: false,
  confirmNew: false,
};

/** Pulls the `{name, confidence}[]` payload out of a service error, safely. */
function readSuggestedNames(payload: unknown): readonly string[] {
  if (!Array.isArray(payload)) return [];

  return payload.flatMap((entry) =>
    typeof entry === 'object' && entry !== null && 'name' in entry
      ? [String((entry as { readonly name: unknown }).name)]
      : [],
  );
}

export function IngredientCreateForm() {
  const [draft, setDraft] = useState<Draft>(EMPTY_DRAFT);
  const [error, setError] = useState<string | null>(null);
  const [suggestedNames, setSuggestedNames] = useState<readonly string[]>([]);
  const [createdName, setCreatedName] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();
  const router = useRouter();

  const unitLabel = BASE_UNIT_LABELS[draft.baseUnit as 'g' | 'ml' | 'pcs'] ?? '';

  function submit(): void {
    setError(null);
    setCreatedName(null);

    startTransition(async () => {
      const result = await createIngredientAction({
        canonicalName: draft.canonicalName,
        baseUnit: draft.baseUnit,
        category: draft.category,
        kcalPer100: draft.kcalPer100,
        avgWeightG: draft.avgWeightG,
        isPantryStaple: draft.isPantryStaple,
        confirmNew: draft.confirmNew,
      });

      if (result.ok) {
        setCreatedName(result.data.canonicalName);
        setDraft(EMPTY_DRAFT);
        setSuggestedNames([]);
        // The list below is a Server Component: the new row appears only once the
        // server tree is re-fetched.
        router.refresh();
        return;
      }

      setError(result.error.message);
      // Only a NEAR-duplicate can be overridden. An exact name clash is refused
      // whatever `confirmNew` says, so offering the checkbox there would just loop
      // the person through the same error — the message already names the row that
      // holds the name.
      const isOverridable = result.error.error === 'similar_ingredient_exists';
      setSuggestedNames(
        isOverridable ? readSuggestedNames(result.error.suggestions) : [],
      );
    });
  }

  function clear(): void {
    setDraft(EMPTY_DRAFT);
    setError(null);
    setSuggestedNames([]);
    setCreatedName(null);
  }

  return (
    <details className="rounded-xl border border-border p-4">
      <summary className="cursor-pointer font-display text-base font-medium">
        Додати продукт
      </summary>

      <div className="mt-4 flex flex-col gap-3">
        <p className="text-sm text-muted-foreground">
          Зазвичай інгредієнти зʼявляються самі, коли ви додаєте страву. Тут — щоб
          завести продукт наперед.
        </p>

        <div className="grid gap-3 sm:grid-cols-2">
          <label className={FIELD_CLASS}>
            Назва
            <Input
              value={draft.canonicalName}
              onChange={(event) =>
                setDraft({
                  ...draft,
                  canonicalName: event.target.value,
                  confirmNew: false,
                })
              }
              autoComplete="off"
              placeholder="напр. гречка"
            />
          </label>

          <label className={FIELD_CLASS}>
            Категорія
            <select
              value={draft.category}
              onChange={(event) => setDraft({ ...draft, category: event.target.value })}
              className={SELECT_CLASS}
            >
              {CATEGORIES.map((category) => (
                <option key={category} value={category}>
                  {CATEGORY_LABELS[category]}
                </option>
              ))}
            </select>
          </label>

          <label className={FIELD_CLASS}>
            Одиниця обліку
            <select
              value={draft.baseUnit}
              onChange={(event) => setDraft({ ...draft, baseUnit: event.target.value })}
              className={SELECT_CLASS}
            >
              {BASE_UNITS.map((unit) => (
                <option key={unit} value={unit}>
                  {BASE_UNIT_LABELS[unit]}
                </option>
              ))}
            </select>
          </label>

          <label className={FIELD_CLASS}>
            Ккал на 100 {unitLabel}
            <Input
              value={draft.kcalPer100}
              onChange={(event) => setDraft({ ...draft, kcalPer100: event.target.value })}
              inputMode="decimal"
              placeholder="можна не вказувати"
            />
          </label>

          <label className={FIELD_CLASS}>
            Вага 1 шт, г
            <Input
              value={draft.avgWeightG}
              onChange={(event) => setDraft({ ...draft, avgWeightG: event.target.value })}
              inputMode="decimal"
              placeholder="щоб рахувати «2 шт»"
            />
          </label>
        </div>

        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={draft.isPantryStaple}
            onChange={(event) =>
              setDraft({ ...draft, isPantryStaple: event.target.checked })
            }
            className="size-4 accent-primary"
          />
          Завжди є вдома — у списку покупок буде окремо, «перевірити вдома»
        </label>

        <p className="text-xs text-muted-foreground">
          Одиницю обліку потім змінити не можна: усі кількості в рецептах
          записуються відносно неї. Порожня калорійність — це «невідомо», а не нуль.
        </p>

        {createdName !== null && (
          <p className="rounded-md bg-primary/10 p-2 text-sm">Додано «{createdName}».</p>
        )}

        {error !== null && (
          <div className="rounded-md bg-destructive/10 p-2 text-sm text-destructive">
            <p>{error}</p>
            {suggestedNames.length > 0 && (
              <label className="mt-2 flex items-start gap-2 text-foreground">
                <input
                  type="checkbox"
                  checked={draft.confirmNew}
                  onChange={(event) =>
                    setDraft({ ...draft, confirmNew: event.target.checked })
                  }
                  className="mt-0.5"
                />
                <span>
                  Це справді інший продукт, не{' '}
                  {suggestedNames.map((name) => `«${name}»`).join(', ')}
                </span>
              </label>
            )}
          </div>
        )}

        <div className="flex flex-wrap gap-2">
          <Button
            type="button"
            size="sm"
            onClick={submit}
            disabled={isPending || draft.canonicalName.trim().length === 0}
          >
            {isPending
              ? 'Зберігаю…'
              : draft.confirmNew
                ? 'Все одно створити'
                : 'Створити'}
          </Button>
          <Button type="button" size="sm" variant="ghost" onClick={clear}>
            Очистити
          </Button>
        </div>
      </div>
    </details>
  );
}
