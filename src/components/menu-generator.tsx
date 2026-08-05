'use client';

import { useRouter } from 'next/navigation';
import { useState, useTransition } from 'react';

import {
  previewMenuAction,
  saveMenuAction,
  type PreviewView,
} from '@/app/menu/actions';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { MEAL_TYPES, type MealType } from '@/domain/types';
import { MEAL_TYPE_LABELS, WEEKDAY_SHORT_LABELS, formatKcal } from '@/lib/labels';
import { DEFAULT_GENERATE_FORM } from '@/schemas/menu';
import { cn } from '@/lib/utils';

/**
 * Generation screen: parameters → preview → save (SPEC §7).
 *
 * The preview is never persisted, so pressing "інший варіант" repeatedly costs
 * nothing and leaves no abandoned menus. Only "Зберегти" writes, and it re-runs
 * generation with the same seed so what gets saved is exactly what was shown.
 */

type MenuGeneratorProps = {
  readonly defaultWeekStart: string;
  readonly dishCount: number;
  readonly hasExistingMenu: boolean;
};

function nextSeed(): number {
  // Client-side entropy only — the domain never touches Math.random.
  return Math.floor(Math.random() * 2_147_483_647);
}

export function MenuGenerator({
  defaultWeekStart,
  dishCount,
  hasExistingMenu,
}: MenuGeneratorProps) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();

  const [weekStart, setWeekStart] = useState(defaultWeekStart);
  const [dailyKcalMin, setDailyKcalMin] = useState(String(DEFAULT_GENERATE_FORM.dailyKcalMin));
  const [dailyKcalMax, setDailyKcalMax] = useState(String(DEFAULT_GENERATE_FORM.dailyKcalMax));
  const [servingsPerMeal, setServingsPerMeal] = useState(
    String(DEFAULT_GENERATE_FORM.servingsPerMeal),
  );
  const [minDaysBetweenRepeats, setMinDaysBetweenRepeats] = useState(
    String(DEFAULT_GENERATE_FORM.minDaysBetweenRepeats),
  );
  const [weekdayMaxCookMin, setWeekdayMaxCookMin] = useState(
    String(DEFAULT_GENERATE_FORM.weekdayMaxCookMin),
  );
  // Annotated: DEFAULT_GENERATE_FORM is `as const`, so the literal `true` would
  // otherwise narrow the state type and make it unsettable.
  const [allowLeftovers, setAllowLeftovers] = useState<boolean>(
    DEFAULT_GENERATE_FORM.allowLeftovers,
  );
  const [enabledMeals, setEnabledMeals] = useState<readonly MealType[]>(MEAL_TYPES);

  const [preview, setPreview] = useState<PreviewView | null>(null);
  const [error, setError] = useState<string | null>(null);

  function buildParams(): unknown {
    return {
      weekStart,
      slots: MEAL_TYPES.map((mealType) => ({
        mealType,
        enabled: enabledMeals.includes(mealType),
      })),
      dailyKcalMin: Number(dailyKcalMin),
      dailyKcalMax: Number(dailyKcalMax),
      servingsPerMeal: Number(servingsPerMeal),
      minDaysBetweenRepeats: Number(minDaysBetweenRepeats),
      weekdayMaxCookMin: Number(weekdayMaxCookMin),
      allowLeftovers,
    };
  }

  function generate(): void {
    setError(null);
    const seed = nextSeed();

    startTransition(async () => {
      const result = await previewMenuAction({ params: buildParams(), seed });
      if (result.ok) setPreview(result.data);
      else {
        setPreview(null);
        setError(result.error.message);
      }
    });
  }

  function save(): void {
    if (preview === null) return;
    setError(null);

    startTransition(async () => {
      // The same seed reproduces the preview exactly — that is what determinism
      // is for.
      const result = await saveMenuAction({ params: buildParams(), seed: preview.seed });
      if (result.ok) router.push('/');
      else setError(result.error.message);
    });
  }

  function toggleMeal(mealType: MealType): void {
    setEnabledMeals(
      enabledMeals.includes(mealType)
        ? enabledMeals.filter((entry) => entry !== mealType)
        : [...enabledMeals, mealType],
    );
  }

  const dates = preview === null ? [] : [...new Set(preview.slots.map((slot) => slot.date))];

  return (
    <div className="flex flex-col gap-6">
      <section className="flex flex-col gap-4 rounded-lg border border-border p-4">
        <h2 className="font-display text-base font-medium">Параметри</h2>

        <div className="grid gap-4 sm:grid-cols-2">
          <div className="flex flex-col gap-2">
            <Label htmlFor="week-start">Тиждень починається з</Label>
            <Input
              id="week-start"
              type="date"
              value={weekStart}
              onChange={(event) => setWeekStart(event.target.value)}
            />
          </div>

          <div className="flex flex-col gap-2">
            <Label htmlFor="servings">Порцій на прийом</Label>
            <Input
              id="servings"
              value={servingsPerMeal}
              onChange={(event) => setServingsPerMeal(event.target.value)}
              inputMode="numeric"
            />
          </div>

          <div className="flex flex-col gap-2">
            <Label htmlFor="kcal-min">Ккал на день, мінімум</Label>
            <Input
              id="kcal-min"
              value={dailyKcalMin}
              onChange={(event) => setDailyKcalMin(event.target.value)}
              inputMode="numeric"
            />
          </div>

          <div className="flex flex-col gap-2">
            <Label htmlFor="kcal-max">Ккал на день, максимум</Label>
            <Input
              id="kcal-max"
              value={dailyKcalMax}
              onChange={(event) => setDailyKcalMax(event.target.value)}
              inputMode="numeric"
            />
          </div>

          <div className="flex flex-col gap-2">
            <Label htmlFor="repeat">Не повторювати частіше, днів</Label>
            <Input
              id="repeat"
              value={minDaysBetweenRepeats}
              onChange={(event) => setMinDaysBetweenRepeats(event.target.value)}
              inputMode="numeric"
            />
          </div>

          <div className="flex flex-col gap-2">
            <Label htmlFor="cook-time">Готування в будні, до хв</Label>
            <Input
              id="cook-time"
              value={weekdayMaxCookMin}
              onChange={(event) => setWeekdayMaxCookMin(event.target.value)}
              inputMode="numeric"
            />
          </div>
        </div>

        <fieldset className="flex flex-col gap-2">
          <legend className="text-sm font-medium">Які прийоми їжі планувати</legend>
          <div className="flex flex-wrap gap-2">
            {MEAL_TYPES.map((mealType) => {
              const isActive = enabledMeals.includes(mealType);
              return (
                <button
                  key={mealType}
                  type="button"
                  onClick={() => toggleMeal(mealType)}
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

        <label className="flex items-start gap-2 text-sm">
          <input
            type="checkbox"
            checked={allowLeftovers}
            onChange={(event) => setAllowLeftovers(event.target.checked)}
            className="mt-1"
          />
          <span>
            Планувати залишки
            <span className="block text-xs text-muted-foreground">
              Зварити раз, з&apos;їсти двічі — найбільша економія часу на кухні.
            </span>
          </span>
        </label>

        <div className="flex flex-wrap gap-3">
          <Button type="button" onClick={generate} disabled={isPending || dishCount === 0}>
            {isPending ? 'Складаю…' : preview === null ? 'Скласти меню' : 'Інший варіант'}
          </Button>
          {preview !== null && (
            <Button type="button" variant="secondary" onClick={save} disabled={isPending}>
              Зберегти
            </Button>
          )}
        </div>

        {hasExistingMenu && (
          <p className="text-xs text-muted-foreground">
            На цей тиждень уже є меню. Збереження замінить його; зафіксовані слоти
            залишаться на місці.
          </p>
        )}
      </section>

      {error !== null && (
        <p className="rounded-md bg-destructive/10 p-3 text-sm text-destructive">{error}</p>
      )}

      {preview !== null && (
        <section className="flex flex-col gap-3">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 className="font-display text-base font-medium">Прев&apos;ю</h2>
            <p className="text-xs text-muted-foreground">
              {preview.distinctIngredients} різних інгредієнтів
              {preview.coveredSlots > 0 && ` · ${preview.coveredSlots} слотів із залишків`}
            </p>
          </div>

          {preview.unfilled.length > 0 && (
            <p className="rounded-md border border-dashed border-destructive/40 p-3 text-sm">
              Не вдалося заповнити {preview.unfilled.length} слотів — у каталозі
              забракло страв, які проходять обмеження. Спробуйте зменшити «не
              повторювати частіше» або розширити межі калорій.
            </p>
          )}

          <ul className="flex flex-col gap-2">
            {dates.map((date, index) => {
              const daySlots = preview.slots.filter((slot) => slot.date === date);
              const total = preview.kcalByDate.find((entry) => entry.date === date)?.total ?? 0;

              return (
                <li key={date} className="rounded-lg border border-border bg-card p-3">
                  <div className="mb-2 flex items-baseline justify-between">
                    <span className="font-display text-sm font-medium text-muted-foreground">
                      {WEEKDAY_SHORT_LABELS[index] ?? ''} {Number(date.slice(8, 10))}
                    </span>
                    <span className="text-xs text-muted-foreground">{formatKcal(total)}</span>
                  </div>

                  <ul className="grid gap-2 sm:grid-cols-3">
                    {daySlots.map((slot) => (
                      <li
                        key={slot.mealType}
                        className={cn(
                          'rounded-md px-3 py-2',
                          slot.isLeftover ? 'bg-leftover-surface' : 'bg-muted/30',
                        )}
                      >
                        <span className="block text-xs text-muted-foreground">
                          {MEAL_TYPE_LABELS[slot.mealType as MealType]}
                        </span>
                        <span className="block text-sm font-medium">
                          {slot.dishName ?? '—'}
                        </span>
                        <span className="block text-xs text-muted-foreground">
                          {slot.isLeftover
                            ? 'залишки · готувати не треба'
                            : formatKcal(slot.kcalPerServing)}
                        </span>
                      </li>
                    ))}
                  </ul>
                </li>
              );
            })}
          </ul>
        </section>
      )}
    </div>
  );
}
