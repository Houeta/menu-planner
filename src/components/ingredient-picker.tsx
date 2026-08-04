'use client';

import { useEffect, useId, useRef, useState, useTransition } from 'react';

import {
  createIngredientAction,
  searchIngredientsAction,
  type PickedIngredient,
} from '@/app/dishes/actions';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { BASE_UNITS, CATEGORIES } from '@/domain/types';
import { BASE_UNIT_LABELS, CATEGORY_LABELS, formatKcal } from '@/lib/labels';
import { cn } from '@/lib/utils';

/**
 * Ingredient autocomplete for the dish form.
 *
 * The behaviour SPEC §7 asks for, in order:
 *
 * 1. Search matches canonical names AND aliases, so typing `лук` finds
 *    `цибуля ріпчаста`.
 * 2. Calories show inline, because that is what makes a wrong pick obvious.
 * 3. Creating a new ingredient is offered ONLY after every suggestion has been
 *    seen and declined — and even then the server can still refuse, because the
 *    duplicate rule lives in `services/`, not in this component.
 */

const DEBOUNCE_MS = 200;
const MIN_QUERY_LENGTH = 2;

type CreateDraft = {
  readonly baseUnit: string;
  readonly category: string;
  readonly kcalPer100: string;
  readonly avgWeightG: string;
  readonly confirmNew: boolean;
};

const EMPTY_DRAFT: CreateDraft = {
  baseUnit: 'g',
  category: 'other',
  kcalPer100: '',
  avgWeightG: '',
  confirmNew: false,
};

export function IngredientPicker({
  value,
  rawName,
  onPick,
  onRawNameChange,
}: {
  readonly value: PickedIngredient | null;
  readonly rawName: string;
  readonly onPick: (picked: PickedIngredient | null) => void;
  readonly onRawNameChange: (name: string) => void;
}) {
  const listId = useId();
  const [matches, setMatches] = useState<readonly PickedIngredient[]>([]);
  const [isOpen, setIsOpen] = useState(false);
  const [searched, setSearched] = useState(false);
  const [showCreate, setShowCreate] = useState(false);
  const [draft, setDraft] = useState<CreateDraft>(EMPTY_DRAFT);
  const [error, setError] = useState<string | null>(null);
  const [suggestedNames, setSuggestedNames] = useState<readonly string[]>([]);
  const [isPending, startTransition] = useTransition();
  const latestQuery = useRef('');

  useEffect(() => {
    if (value !== null) return;

    const query = rawName.trim();
    if (query.length < MIN_QUERY_LENGTH) {
      setMatches([]);
      setSearched(false);
      return;
    }

    latestQuery.current = query;
    const timer = setTimeout(() => {
      void searchIngredientsAction(query).then((result) => {
        // Ignore a response that arrived after the query moved on.
        if (latestQuery.current !== query) return;
        setMatches(result.ok ? result.data : []);
        setSearched(true);
        setIsOpen(true);
      });
    }, DEBOUNCE_MS);

    return () => clearTimeout(timer);
  }, [rawName, value]);

  function reset(): void {
    setShowCreate(false);
    setDraft(EMPTY_DRAFT);
    setError(null);
    setSuggestedNames([]);
  }

  function pick(ingredient: PickedIngredient): void {
    onPick(ingredient);
    onRawNameChange(ingredient.canonicalName);
    setIsOpen(false);
    reset();
  }

  function clear(): void {
    onPick(null);
    onRawNameChange('');
    setMatches([]);
    setSearched(false);
    reset();
  }

  function submitNewIngredient(): void {
    setError(null);
    startTransition(async () => {
      const result = await createIngredientAction({
        canonicalName: rawName.trim(),
        baseUnit: draft.baseUnit,
        category: draft.category,
        kcalPer100: draft.kcalPer100,
        avgWeightG: draft.avgWeightG,
        confirmNew: draft.confirmNew,
      });

      if (result.ok) {
        pick(result.data);
        return;
      }

      setError(result.error.message);
      // The server found similar names: surface them and require confirmation,
      // rather than letting the form quietly create a duplicate.
      const suggestions = result.error.suggestions;
      if (Array.isArray(suggestions)) {
        setSuggestedNames(
          suggestions.flatMap((entry) =>
            typeof entry === 'object' && entry !== null && 'name' in entry
              ? [String((entry as { name: unknown }).name)]
              : [],
          ),
        );
      }
    });
  }

  const canOfferCreation =
    value === null && searched && rawName.trim().length >= MIN_QUERY_LENGTH;

  return (
    <div className="relative">
      <div className="flex items-center gap-2">
        <Input
          value={rawName}
          onChange={(event) => {
            onRawNameChange(event.target.value);
            if (value !== null) onPick(null);
          }}
          onFocus={() => setIsOpen(matches.length > 0)}
          placeholder="Інгредієнт"
          aria-label="Назва інгредієнта"
          aria-expanded={isOpen}
          aria-controls={listId}
          autoComplete="off"
          className={cn(value !== null && 'border-primary/60 bg-primary/5')}
        />
        {value !== null && (
          <Button type="button" variant="ghost" size="sm" onClick={clear}>
            Змінити
          </Button>
        )}
      </div>

      {value === null && isOpen && matches.length > 0 && (
        <ul
          id={listId}
          className="absolute z-30 mt-1 w-full overflow-hidden rounded-md border border-border bg-popover shadow-lg"
        >
          {matches.map((match) => (
            <li key={match.id}>
              <button
                type="button"
                onClick={() => pick(match)}
                className="flex w-full items-baseline justify-between gap-3 px-3 py-2 text-left text-sm hover:bg-accent/40"
              >
                <span className="flex flex-col">
                  <span>{match.canonicalName}</span>
                  {match.matchedOn === 'alias' && (
                    <span className="text-xs text-muted-foreground">
                      знайдено за «{match.matchedText}»
                    </span>
                  )}
                </span>
                <span className="shrink-0 text-xs text-muted-foreground">
                  {match.kcalPer100 === null
                    ? 'ккал невідомо'
                    : `${formatKcal(match.kcalPer100)} / 100 ${BASE_UNIT_LABELS[match.baseUnit]}`}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}

      {canOfferCreation && !showCreate && (
        <p className="mt-1 text-xs text-muted-foreground">
          {matches.length === 0 ? 'Нічого не знайдено. ' : 'Не те, що потрібно? '}
          <button
            type="button"
            onClick={() => setShowCreate(true)}
            className="font-medium text-primary underline underline-offset-2"
          >
            Створити «{rawName.trim()}»
          </button>
        </p>
      )}

      {showCreate && (
        <div className="mt-2 flex flex-col gap-3 rounded-md border border-dashed border-border bg-muted/40 p-3">
          <p className="text-sm font-medium">Новий інгредієнт: «{rawName.trim()}»</p>

          <div className="grid grid-cols-2 gap-3">
            <div className="flex flex-col gap-1">
              <Label htmlFor={`${listId}-unit`} className="text-xs">
                Одиниця обліку
              </Label>
              <select
                id={`${listId}-unit`}
                value={draft.baseUnit}
                onChange={(event) => setDraft({ ...draft, baseUnit: event.target.value })}
                className="h-9 rounded-md border border-input bg-transparent px-2 text-sm"
              >
                {BASE_UNITS.map((unit) => (
                  <option key={unit} value={unit}>
                    {BASE_UNIT_LABELS[unit]}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex flex-col gap-1">
              <Label htmlFor={`${listId}-category`} className="text-xs">
                Категорія
              </Label>
              <select
                id={`${listId}-category`}
                value={draft.category}
                onChange={(event) => setDraft({ ...draft, category: event.target.value })}
                className="h-9 rounded-md border border-input bg-transparent px-2 text-sm"
              >
                {CATEGORIES.map((category) => (
                  <option key={category} value={category}>
                    {CATEGORY_LABELS[category]}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex flex-col gap-1">
              <Label htmlFor={`${listId}-kcal`} className="text-xs">
                Ккал на 100 {BASE_UNIT_LABELS[draft.baseUnit as 'g' | 'ml' | 'pcs'] ?? ''}
              </Label>
              <Input
                id={`${listId}-kcal`}
                value={draft.kcalPer100}
                onChange={(event) => setDraft({ ...draft, kcalPer100: event.target.value })}
                inputMode="decimal"
                placeholder="можна не вказувати"
              />
            </div>

            {draft.baseUnit === 'pcs' && (
              <div className="flex flex-col gap-1">
                <Label htmlFor={`${listId}-weight`} className="text-xs">
                  Вага 1 шт, г
                </Label>
                <Input
                  id={`${listId}-weight`}
                  value={draft.avgWeightG}
                  onChange={(event) => setDraft({ ...draft, avgWeightG: event.target.value })}
                  inputMode="decimal"
                  placeholder="напр. 58"
                />
              </div>
            )}
          </div>

          <p className="text-xs text-muted-foreground">
            Порожнє поле калорійності означає «невідомо» — і так і буде показано.
            Нуль там ставити не треба.
          </p>

          {error !== null && (
            <div className="rounded-md bg-destructive/10 p-2 text-xs text-destructive">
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
                    Це справді інший продукт, не {suggestedNames.map((n) => `«${n}»`).join(', ')}
                  </span>
                </label>
              )}
            </div>
          )}

          <div className="flex gap-2">
            <Button
              type="button"
              size="sm"
              onClick={submitNewIngredient}
              disabled={isPending || rawName.trim().length < MIN_QUERY_LENGTH}
            >
              {isPending ? 'Зберігаю…' : 'Створити'}
            </Button>
            <Button type="button" size="sm" variant="ghost" onClick={reset}>
              Скасувати
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
