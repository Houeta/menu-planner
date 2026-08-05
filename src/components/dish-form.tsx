'use client';

import { useRouter } from 'next/navigation';
import { useMemo, useState, useTransition } from 'react';

import {
  createDishAction,
  uploadDishImageAction,
  type PickedIngredient,
} from '@/app/dishes/actions';
import { DishImage } from '@/components/dish-image';
import { IngredientPicker } from '@/components/ingredient-picker';
import { KcalFigure } from '@/components/kcal-figure';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { computeDishKcal } from '@/domain/kcal';
import { MEAL_TYPES, UNITS, type DishWithIngredients, type MealType, type Unit } from '@/domain/types';
import { MEAL_TYPE_LABELS, UNIT_LABELS } from '@/lib/labels';

/**
 * The dish form — the most frequent manual operation in the product (SPEC §7).
 *
 * The calorie total updates as ingredients are typed, and it is computed by
 * `domain/kcal.ts` running IN THE BROWSER. That is the concrete payoff of keeping
 * the domain free of framework and I/O dependencies: the number shown while
 * typing comes from the very function that will compute the stored value, so
 * there is no second implementation to drift and no round-trip per keystroke.
 */

type IngredientRow = {
  readonly key: number;
  readonly picked: PickedIngredient | null;
  readonly rawName: string;
  readonly amount: string;
  readonly unit: Unit;
  readonly isOptional: boolean;
  readonly note: string;
};

function emptyRow(key: number): IngredientRow {
  return {
    key,
    picked: null,
    rawName: '',
    amount: '',
    unit: 'g',
    isOptional: false,
    note: '',
  };
}

function parseAmount(raw: string): number | null {
  const value = Number(raw.trim().replace(',', '.'));
  return Number.isFinite(value) && value > 0 ? value : null;
}

/** Placeholder metadata: kcal computation reads none of these fields. */
const INGREDIENT_STUB = {
  isPantryStaple: false,
  shelfLifeDays: null,
  createdAt: '',
} as const;

export function DishForm() {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();

  const [name, setName] = useState('');
  const [mealTypes, setMealTypes] = useState<readonly MealType[]>(['dinner']);
  const [baseServings, setBaseServings] = useState('2');
  const [cookTimeMin, setCookTimeMin] = useState('30');
  const [prepAheadHours, setPrepAheadHours] = useState('');
  const [batchFriendly, setBatchFriendly] = useState(false);
  const [recipeUrl, setRecipeUrl] = useState('');
  // One field, two ways in: paste a link, or upload a photo and get a path back.
  const [imageUrl, setImageUrl] = useState('');
  const [imageError, setImageError] = useState<string | null>(null);
  const [isUploading, setIsUploading] = useState(false);
  const [notes, setNotes] = useState('');
  const [kcalOverride, setKcalOverride] = useState('');
  const [rows, setRows] = useState<readonly IngredientRow[]>([emptyRow(0), emptyRow(1)]);
  const [nextKey, setNextKey] = useState(2);
  const [error, setError] = useState<string | null>(null);
  const [unresolved, setUnresolved] = useState<readonly { input: string; suggestions: string[] }[]>(
    [],
  );

  const servings = Number(baseServings) > 0 ? Number(baseServings) : 1;

  /**
   * Uploads a chosen photo and adopts the path it is served from.
   *
   * Uploaded immediately rather than on submit, so the person sees the actual
   * picture — and any rejection — while still on the form. The path lands in the
   * same `imageUrl` field a pasted link would, which is why everything downstream
   * needs to know about only one field.
   */
  async function uploadImage(file: File): Promise<void> {
    setImageError(null);
    setIsUploading(true);

    const body = new FormData();
    body.set('image', file);
    const result = await uploadDishImageAction(body);

    setIsUploading(false);
    if (result.ok) {
      setImageUrl(result.data.url);
      return;
    }
    setImageError(result.error.message);
  }

  /**
   * Live calorie preview, built as a synthetic dish so the real domain function
   * can be reused unchanged.
   */
  const kcal = useMemo(() => {
    const lines = rows.flatMap((row) => {
      const amount = parseAmount(row.amount);
      if (row.picked === null || amount === null) return [];
      return [
        {
          dishId: 0,
          ingredientId: row.picked.id,
          amount,
          unit: row.unit,
          isOptional: row.isOptional,
          note: null,
          ingredient: { ...INGREDIENT_STUB, ...row.picked },
        },
      ];
    });

    const synthetic: DishWithIngredients = {
      id: 0,
      name,
      mealTypes,
      baseServings: servings,
      cookTimeMin: 0,
      prepAheadHours: null,
      batchFriendly: false,
      recipeUrl: null,
      imageUrl: null,
      notes: null,
      kcalOverride: parseAmount(kcalOverride),
      isArchived: false,
      createdAt: '',
      ingredients: lines,
    };

    return computeDishKcal(synthetic);
  }, [rows, servings, kcalOverride, name, mealTypes]);

  /**
   * Functional updates are required, not stylistic.
   *
   * Picking a suggestion fires `onPick` and `onRawNameChange` back to back in one
   * event handler. With `setRows(rows.map(...))` both calls read the same stale
   * snapshot, so the second overwrites the first and the chosen ingredient is
   * silently discarded — the calorie preview then reads "невідомо" and submission
   * falls back to the raw text.
   */
  function updateRow(key: number, patch: Partial<IngredientRow>): void {
    setRows((current) =>
      current.map((row) => (row.key === key ? { ...row, ...patch } : row)),
    );
  }

  function addRow(): void {
    setRows((current) => [...current, emptyRow(nextKey)]);
    setNextKey((current) => current + 1);
  }

  function removeRow(key: number): void {
    setRows((current) =>
      current.length === 1 ? current : current.filter((row) => row.key !== key),
    );
  }

  function toggleMealType(mealType: MealType): void {
    setMealTypes(
      mealTypes.includes(mealType)
        ? mealTypes.filter((entry) => entry !== mealType)
        : [...mealTypes, mealType],
    );
  }

  function submit(): void {
    setError(null);
    setUnresolved([]);

    const lines = rows.flatMap((row) => {
      const amount = parseAmount(row.amount);
      const ingredientName = row.picked?.canonicalName ?? row.rawName.trim();
      if (ingredientName.length === 0 || amount === null) return [];
      return [
        {
          name: ingredientName,
          amount,
          unit: row.unit,
          isOptional: row.isOptional,
          note: row.note.trim().length === 0 ? null : row.note.trim(),
        },
      ];
    });

    if (lines.length === 0) {
      setError('Додайте хоча б один інгредієнт із кількістю.');
      return;
    }

    startTransition(async () => {
      const result = await createDishAction({
        name: name.trim(),
        mealTypes,
        baseServings: servings,
        cookTimeMin: Number(cookTimeMin) || 0,
        prepAheadHours: prepAheadHours.trim() === '' ? null : Number(prepAheadHours),
        batchFriendly,
        recipeUrl: recipeUrl.trim() === '' ? null : recipeUrl.trim(),
        imageUrl: imageUrl.trim() === '' ? null : imageUrl.trim(),
        notes: notes.trim() === '' ? null : notes.trim(),
        kcalOverride: parseAmount(kcalOverride),
        ingredients: lines,
      });

      if (result.ok) {
        router.push(`/dishes/${result.data.id}`);
        return;
      }

      setError(result.error.message);

      // Unknown ingredients come back with scored suggestions so the person can
      // fix the row without leaving the form (SPEC §8).
      const raw = result.error.unresolved;
      if (Array.isArray(raw)) {
        setUnresolved(
          raw.flatMap((entry) => {
            if (typeof entry !== 'object' || entry === null) return [];
            const record = entry as { input?: unknown; suggestions?: unknown };
            const suggestions = Array.isArray(record.suggestions)
              ? record.suggestions.flatMap((suggestion) =>
                  typeof suggestion === 'object' && suggestion !== null && 'name' in suggestion
                    ? [String((suggestion as { name: unknown }).name)]
                    : [],
                )
              : [];
            return [{ input: String(record.input ?? ''), suggestions }];
          }),
        );
      }
    });
  }

  return (
    <form
      className="flex flex-col gap-6"
      onSubmit={(event) => {
        event.preventDefault();
        submit();
      }}
    >
      <div className="flex flex-col gap-2">
        <Label htmlFor="dish-name">Назва страви</Label>
        <Input
          id="dish-name"
          value={name}
          onChange={(event) => setName(event.target.value)}
          placeholder="напр. Борщ"
          required
          minLength={2}
        />
      </div>

      <fieldset className="flex flex-col gap-2">
        <legend className="text-sm font-medium">Коли подавати</legend>
        <div className="flex flex-wrap gap-2">
          {MEAL_TYPES.map((mealType) => {
            const isActive = mealTypes.includes(mealType);
            return (
              <button
                key={mealType}
                type="button"
                onClick={() => toggleMealType(mealType)}
                aria-pressed={isActive}
                className={
                  isActive
                    ? 'rounded-full bg-primary px-4 py-2 text-sm font-medium text-primary-foreground'
                    : 'rounded-full border border-border px-4 py-2 text-sm text-muted-foreground'
                }
              >
                {MEAL_TYPE_LABELS[mealType]}
              </button>
            );
          })}
        </div>
      </fieldset>

      <div className="grid grid-cols-2 gap-4">
        <div className="flex flex-col gap-2">
          <Label htmlFor="dish-servings">Порцій</Label>
          <Input
            id="dish-servings"
            value={baseServings}
            onChange={(event) => setBaseServings(event.target.value)}
            inputMode="numeric"
          />
        </div>
        <div className="flex flex-col gap-2">
          <Label htmlFor="dish-time">Час готування, хв</Label>
          <Input
            id="dish-time"
            value={cookTimeMin}
            onChange={(event) => setCookTimeMin(event.target.value)}
            inputMode="numeric"
          />
        </div>
      </div>

      <section className="flex flex-col gap-3">
        <div className="flex items-baseline justify-between">
          <h2 className="text-sm font-medium">Інгредієнти</h2>
          <p className="text-sm text-muted-foreground">
            На порцію: <KcalFigure kcal={kcal} className="font-medium text-foreground" />
          </p>
        </div>

        <ul className="flex flex-col gap-4">
          {rows.map((row) => (
            <li key={row.key} className="rounded-lg border border-border p-3">
              <IngredientPicker
                value={row.picked}
                rawName={row.rawName}
                onPick={(picked) => {
                  // Adopt the ingredient's own unit as a sensible default.
                  updateRow(row.key, {
                    picked,
                    ...(picked !== null && row.amount === '' ? { unit: picked.baseUnit } : {}),
                  });
                }}
                onRawNameChange={(rawName) => updateRow(row.key, { rawName })}
              />

              <div className="mt-3 flex flex-wrap items-end gap-3">
                <div className="flex w-24 flex-col gap-1">
                  <Label htmlFor={`amount-${row.key}`} className="text-xs">
                    Кількість
                  </Label>
                  <Input
                    id={`amount-${row.key}`}
                    value={row.amount}
                    onChange={(event) => updateRow(row.key, { amount: event.target.value })}
                    inputMode="decimal"
                  />
                </div>

                <div className="flex w-28 flex-col gap-1">
                  <Label htmlFor={`unit-${row.key}`} className="text-xs">
                    Одиниця
                  </Label>
                  <select
                    id={`unit-${row.key}`}
                    value={row.unit}
                    onChange={(event) =>
                      updateRow(row.key, { unit: event.target.value as Unit })
                    }
                    className="h-9 rounded-md border border-input bg-transparent px-2 text-sm"
                  >
                    {UNITS.map((unit) => (
                      <option key={unit} value={unit}>
                        {UNIT_LABELS[unit]}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="flex min-w-40 flex-1 flex-col gap-1">
                  <Label htmlFor={`note-${row.key}`} className="text-xs">
                    Примітка
                  </Label>
                  <Input
                    id={`note-${row.key}`}
                    value={row.note}
                    onChange={(event) => updateRow(row.key, { note: event.target.value })}
                    placeholder="напр. дрібно порізати"
                  />
                </div>

                <label className="flex items-center gap-2 text-sm text-muted-foreground">
                  <input
                    type="checkbox"
                    checked={row.isOptional}
                    onChange={(event) =>
                      updateRow(row.key, { isOptional: event.target.checked })
                    }
                  />
                  За бажанням
                </label>

                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => removeRow(row.key)}
                  disabled={rows.length === 1}
                >
                  Прибрати
                </Button>
              </div>
            </li>
          ))}
        </ul>

        <Button type="button" variant="outline" size="sm" onClick={addRow} className="self-start">
          Додати інгредієнт
        </Button>
      </section>

      {/* Its own section rather than buried under "Додатково": the picture is what
          the dish is recognised by everywhere it appears. */}
      <section className="flex flex-col gap-3">
        <h2 className="font-display text-sm font-medium">Фото страви</h2>

        <div className="flex items-start gap-3">
          {imageUrl.trim() === '' ? (
            <div
              aria-hidden="true"
              className="flex size-20 shrink-0 items-center justify-center rounded-lg border border-dashed border-input text-xs text-muted-foreground"
            >
              нема фото
            </div>
          ) : (
            <DishImage src={imageUrl.trim()} size="md" />
          )}

          <div className="flex min-w-0 flex-1 flex-col gap-2">
            <Label htmlFor="dish-image-url">Посилання на фото</Label>
            <Input
              id="dish-image-url"
              value={imageUrl}
              onChange={(event) => {
                setImageUrl(event.target.value);
                setImageError(null);
              }}
              inputMode="url"
              placeholder="https://…"
            />

            <div className="flex flex-wrap items-center gap-2">
              <Label
                htmlFor="dish-image-file"
                className="cursor-pointer rounded-md border border-input px-3 py-1.5 text-xs font-medium hover:bg-muted"
              >
                {isUploading ? 'Завантаження…' : 'Або вибрати файл'}
              </Label>
              <input
                id="dish-image-file"
                type="file"
                accept="image/jpeg,image/png,image/webp,image/gif"
                className="sr-only"
                disabled={isUploading}
                onChange={(event) => {
                  const file = event.target.files?.[0] ?? null;
                  // Clear the input so re-picking the same file fires onChange again.
                  event.target.value = '';
                  if (file !== null) void uploadImage(file);
                }}
              />

              {imageUrl.trim() !== '' && (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => {
                    setImageUrl('');
                    setImageError(null);
                  }}
                >
                  Прибрати
                </Button>
              )}
            </div>

            {imageError !== null && (
              <p className="text-xs text-destructive">{imageError}</p>
            )}
          </div>
        </div>
      </section>

      <details className="rounded-lg border border-border p-3">
        <summary className="cursor-pointer text-sm font-medium">Додатково</summary>
        <div className="mt-4 flex flex-col gap-4">
          <div className="flex flex-col gap-2">
            <Label htmlFor="dish-url">Посилання на рецепт</Label>
            <Input
              id="dish-url"
              value={recipeUrl}
              onChange={(event) => setRecipeUrl(event.target.value)}
              inputMode="url"
              placeholder="https://…"
            />
          </div>

          <div className="grid grid-cols-2 gap-4">
            <div className="flex flex-col gap-2">
              <Label htmlFor="dish-prep">Підготувати заздалегідь, год</Label>
              <Input
                id="dish-prep"
                value={prepAheadHours}
                onChange={(event) => setPrepAheadHours(event.target.value)}
                inputMode="numeric"
                placeholder="напр. 12"
              />
            </div>
            <div className="flex flex-col gap-2">
              <Label htmlFor="dish-kcal">Ккал на порцію вручну</Label>
              <Input
                id="dish-kcal"
                value={kcalOverride}
                onChange={(event) => setKcalOverride(event.target.value)}
                inputMode="decimal"
                placeholder="якщо розрахунок неточний"
              />
            </div>
          </div>

          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={batchFriendly}
              onChange={(event) => setBatchFriendly(event.target.checked)}
            />
            Смачно й наступного дня — можна планувати як залишки
          </label>

          <div className="flex flex-col gap-2">
            <Label htmlFor="dish-notes">Примітки</Label>
            <Textarea
              id="dish-notes"
              value={notes}
              onChange={(event) => setNotes(event.target.value)}
              rows={3}
            />
          </div>
        </div>
      </details>

      {error !== null && (
        <div className="rounded-md bg-destructive/10 p-3 text-sm text-destructive">
          <p>{error}</p>
          {unresolved.length > 0 && (
            <ul className="mt-2 flex flex-col gap-1 text-foreground">
              {unresolved.map((entry) => (
                <li key={entry.input}>
                  «{entry.input}»:{' '}
                  {entry.suggestions.length === 0
                    ? 'схожого нічого не знайдено — створіть новий інгредієнт'
                    : `можливо, ${entry.suggestions.map((s) => `«${s}»`).join(' або ')}`}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      <div className="flex gap-3">
        <Button type="submit" disabled={isPending}>
          {isPending ? 'Зберігаю…' : 'Зберегти страву'}
        </Button>
        <Button type="button" variant="ghost" onClick={() => router.push('/dishes')}>
          Скасувати
        </Button>
      </div>
    </form>
  );
}
