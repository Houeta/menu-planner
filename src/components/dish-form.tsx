'use client';

import { useRouter } from 'next/navigation';
import { useMemo, useState, useTransition } from 'react';

import {
  createDishAction,
  updateDishAction,
  uploadDishImageAction,
  type PickedIngredient,
} from '@/app/dishes/actions';
import { DishImage } from '@/components/dish-image';
import {
  DishIngredientRows,
  emptyRow,
  parseAmount,
  type IngredientRow,
} from '@/components/dish-ingredient-rows';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { computeDishKcal } from '@/domain/kcal';
import { MEAL_TYPES, type DishWithIngredients, type MealType, type Unit } from '@/domain/types';
import { MEAL_TYPE_LABELS } from '@/lib/labels';

/**
 * The dish form — the most frequent manual operation in the product (SPEC §7).
 *
 * The calorie total updates as ingredients are typed, and it is computed by
 * `domain/kcal.ts` running IN THE BROWSER. That is the concrete payoff of keeping
 * the domain free of framework and I/O dependencies: the number shown while
 * typing comes from the very function that will compute the stored value, so
 * there is no second implementation to drift and no round-trip per keystroke.
 *
 * One component serves both creating and editing. An edit form is the same fields
 * with the same live preview and the same ingredient resolution; a separate copy
 * would be exactly where the two drift, and the drift would stay invisible until
 * somebody's saved dish came back with different calories.
 */

/** A recipe line already resolved to a catalogue row, ready to seed a row with. */
export type DishFormIngredient = {
  readonly picked: PickedIngredient;
  readonly amount: number;
  readonly unit: Unit;
  readonly isOptional: boolean;
  readonly note: string | null;
};

/** Everything needed to reopen an existing dish in this form. */
export type DishFormInitial = {
  readonly id: number;
  readonly name: string;
  readonly mealTypes: readonly MealType[];
  readonly baseServings: number;
  readonly cookTimeMin: number;
  readonly prepAheadHours: number | null;
  readonly batchFriendly: boolean;
  readonly recipeUrl: string | null;
  readonly imageUrl: string | null;
  readonly notes: string | null;
  readonly kcalOverride: number | null;
  readonly ingredients: readonly DishFormIngredient[];
};

export type DishFormProps = { readonly dish?: DishFormInitial };

/** A blank form opens with two lines: one is never enough, three looks like a chore. */
const BLANK_ROW_COUNT = 2;

const DEFAULT_MEAL_TYPES: readonly MealType[] = ['dinner'];
const DEFAULT_SERVINGS = '2';
const DEFAULT_COOK_TIME_MIN = '30';

/** Placeholder metadata: kcal computation reads none of these fields. */
const INGREDIENT_STUB = {
  isPantryStaple: false,
  shelfLifeDays: null,
  createdAt: '',
} as const;

function seedRows(dish: DishFormInitial | undefined): readonly IngredientRow[] {
  if (dish === undefined || dish.ingredients.length === 0) {
    return Array.from({ length: BLANK_ROW_COUNT }, (_, index) => emptyRow(index));
  }

  return dish.ingredients.map((line, index) => ({
    key: index,
    picked: line.picked,
    // Seeded alongside `picked` so the field reads as chosen, not as free text.
    rawName: line.picked.canonicalName,
    amount: String(line.amount),
    unit: line.unit,
    isOptional: line.isOptional,
    note: line.note ?? '',
  }));
}

/** `null` is "not set" and renders as an empty field, never as `"null"` or `0`. */
function numberField(value: number | null | undefined): string {
  return value === null || value === undefined ? '' : String(value);
}

export function DishForm({ dish }: DishFormProps) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const isEditing = dish !== undefined;

  const [name, setName] = useState(dish?.name ?? '');
  const [mealTypes, setMealTypes] = useState<readonly MealType[]>(
    dish?.mealTypes ?? DEFAULT_MEAL_TYPES,
  );
  const [baseServings, setBaseServings] = useState(
    dish === undefined ? DEFAULT_SERVINGS : String(dish.baseServings),
  );
  const [cookTimeMin, setCookTimeMin] = useState(
    dish === undefined ? DEFAULT_COOK_TIME_MIN : String(dish.cookTimeMin),
  );
  const [prepAheadHours, setPrepAheadHours] = useState(numberField(dish?.prepAheadHours));
  const [batchFriendly, setBatchFriendly] = useState(dish?.batchFriendly ?? false);
  const [recipeUrl, setRecipeUrl] = useState(dish?.recipeUrl ?? '');
  // One field, two ways in: paste a link, or upload a photo and get a path back.
  const [imageUrl, setImageUrl] = useState(dish?.imageUrl ?? '');
  const [imageError, setImageError] = useState<string | null>(null);
  const [isUploading, setIsUploading] = useState(false);
  const [notes, setNotes] = useState(dish?.notes ?? '');
  const [kcalOverride, setKcalOverride] = useState(numberField(dish?.kcalOverride));
  const [rows, setRows] = useState<readonly IngredientRow[]>(() => seedRows(dish));
  // Row keys must never be reused, or React would carry one row's picker into the next.
  const [nextKey, setNextKey] = useState(
    () => Math.max(dish?.ingredients.length ?? 0, BLANK_ROW_COUNT),
  );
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

  /**
   * Unknown ingredients come back with scored suggestions, so the person can fix
   * the row without leaving the form (SPEC §8).
   */
  function adoptUnresolved(raw: unknown): void {
    if (!Array.isArray(raw)) return;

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

  function submit(): void {
    setError(null);
    setUnresolved([]);

    /*
     * A row is skipped only when it is ENTIRELY empty — a spare nobody filled in.
     *
     * Anything half-filled is a mistake and is reported. Silently dropping such a row
     * was survivable while this form only created dishes, where the extra rows really
     * are blanks; in edit mode every row on screen is a STORED recipe line, so the
     * same rule quietly deleted an ingredient — clear the amount on «сіль» to retype
     * it, press save, and the salt is gone from the dish with nothing said.
     */
    const nameOf = (row: IngredientRow): string =>
      row.picked?.canonicalName ?? row.rawName.trim();

    const filled = rows.filter(
      (row) => nameOf(row).length > 0 || row.amount.trim().length > 0,
    );

    const missingAmount = filled.filter((row) => parseAmount(row.amount) === null);
    if (missingAmount.length > 0) {
      const names = missingAmount.map((row) => nameOf(row) || 'рядок без назви');
      setError(`Вкажіть кількість числом для: ${names.join(', ')}.`);
      return;
    }

    if (filled.some((row) => nameOf(row).length === 0)) {
      setError('У кожному заповненому рядку виберіть інгредієнт.');
      return;
    }

    const lines = filled.map((row) => ({
      name: nameOf(row),
      amount: parseAmount(row.amount) ?? 0,
      unit: row.unit,
      isOptional: row.isOptional,
      note: row.note.trim().length === 0 ? null : row.note.trim(),
    }));

    if (lines.length === 0) {
      setError('Додайте хоча б один інгредієнт із кількістю.');
      return;
    }

    /*
     * Validated rather than coerced. `Number('') || 0` turned an emptied field into a
     * real value — a dish silently became "1 порція" or "0 хв", which the schema
     * accepts, so nothing anywhere would have complained. Servings in particular
     * scales every ingredient on the shopping list.
     */
    const parsedServings = Number(baseServings.trim());
    if (!Number.isInteger(parsedServings) || parsedServings < 1) {
      setError('Кількість порцій має бути цілим числом, більшим за нуль.');
      return;
    }

    const parsedCookTime = Number(cookTimeMin.trim());
    if (cookTimeMin.trim().length === 0 || !Number.isInteger(parsedCookTime) || parsedCookTime < 0) {
      setError('Вкажіть час готування в хвилинах.');
      return;
    }

    const payload = {
      name: name.trim(),
      mealTypes,
      baseServings: parsedServings,
      cookTimeMin: parsedCookTime,
      prepAheadHours: prepAheadHours.trim() === '' ? null : Number(prepAheadHours),
      batchFriendly,
      recipeUrl: recipeUrl.trim() === '' ? null : recipeUrl.trim(),
      imageUrl: imageUrl.trim() === '' ? null : imageUrl.trim(),
      notes: notes.trim() === '' ? null : notes.trim(),
      kcalOverride: parseAmount(kcalOverride),
      ingredients: lines,
    };

    startTransition(async () => {
      const result = isEditing
        ? await updateDishAction({ ...payload, id: dish.id })
        : await createDishAction(payload);

      if (result.ok) {
        router.push(`/dishes/${result.data.id}`);
        // Without this the client router can serve the pre-edit page from cache.
        router.refresh();
        return;
      }

      setError(result.error.message);
      adoptUnresolved(result.error.unresolved);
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

      <DishIngredientRows
        rows={rows}
        kcal={kcal}
        onUpdateRow={updateRow}
        onAddRow={addRow}
        onRemoveRow={removeRow}
      />

      {/* Its own section rather than buried under "Додатково": the picture is what
          the dish is recognised by everywhere it appears. */}
      <section className="flex flex-col gap-3">
        <h2 className="font-display text-sm font-medium">Фото страви</h2>

        <div className="flex items-start gap-3">
          {/* Draws the design's placeholder when empty, so this needs no branch. */}
          <DishImage src={imageUrl.trim() === '' ? null : imageUrl.trim()} size="md" />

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
          {isPending ? 'Зберігаю…' : isEditing ? 'Зберегти зміни' : 'Зберегти страву'}
        </Button>
        <Button
          type="button"
          variant="ghost"
          onClick={() => router.push(isEditing ? `/dishes/${dish.id}` : '/dishes')}
        >
          Скасувати
        </Button>
      </div>
    </form>
  );
}
