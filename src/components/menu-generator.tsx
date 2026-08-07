'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState, useTransition } from 'react';

import {
  previewMenuAction,
  saveManualMenuAction,
  saveMenuAction,
  type PreviewView,
} from '@/app/menu/actions';
import { KcalDayReadout } from '@/components/kcal-day-readout';
import { ManualMenuBuilder } from '@/components/manual-menu-builder';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { weekDates } from '@/domain/dates';
import { householdKcalBand, type PersonKcalBand } from '@/domain/kcal-targets';
import { applyBento } from '@/domain/manual';
import { MEAL_TYPES, type MealType } from '@/domain/types';
import {
  MEAL_TYPE_LABELS,
  WEEKDAY_SHORT_LABELS,
  formatDayMonth,
  formatKcal,
  formatWeekRange,
} from '@/lib/labels';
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
  /**
   * Everyone eating this week, with their own targets.
   *
   * Drives both the prefilled band (their sum) and the per-day readout, so the
   * screen never shows a household figure without saying whose it is.
   */
  readonly people: readonly PersonKcalBand[];
};

function nextSeed(): number {
  // Client-side entropy only — the domain never touches Math.random.
  return Math.floor(Math.random() * 2_147_483_647);
}

export function MenuGenerator({
  defaultWeekStart,
  dishCount,
  hasExistingMenu,
  people,
}: MenuGeneratorProps) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();

  // The band to plan against is the sum of everyone's own targets — they eat from
  // the same pots. Falls back to the generic default only when nobody has set one.
  const householdBand = householdKcalBand(people);
  // Names the field's basis inline, so "3000" is never mistaken for one person's day.
  const peopleSuffix = people.length > 1 ? ` на ${people.length === 2 ? 'двох' : `${people.length} осіб`}` : '';

  const [weekStart, setWeekStart] = useState(defaultWeekStart);
  const [dailyKcalMin, setDailyKcalMin] = useState(
    String(householdBand?.min ?? DEFAULT_GENERATE_FORM.dailyKcalMin),
  );
  const [dailyKcalMax, setDailyKcalMax] = useState(
    String(householdBand?.max ?? DEFAULT_GENERATE_FORM.dailyKcalMax),
  );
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

  const [mode, setMode] = useState<'auto' | 'manual'>('auto');
  const [isBento, setIsBento] = useState(false);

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
      if (isBento) {
        // Bento restructures the generated week, so it is saved as an explicit set
        // of slots. Re-running the generator here would throw that restructuring
        // away — the saved week has to be the week that was shown.
        const restructured = applyBento(
          preview.slots.map((slot) => ({
            date: slot.date,
            mealType: slot.mealType as MealType,
            dishId: slot.dishId,
            servings: slot.servings,
            coveredBySlotKey: null,
            isLocked: false,
          })),
          weekDates(weekStart),
        );

        const bentoResult = await saveManualMenuAction({
          params: buildParams(),
          slots: restructured,
        });
        if (bentoResult.ok) router.push('/');
        else setError(bentoResult.error.message);
        return;
      }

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
      {/* Mode first: it decides what the rest of the screen is for. */}
      <section className="flex flex-col gap-3 rounded-lg border border-border p-4">
        <div
          role="radiogroup"
          aria-label="Як складати меню"
          className="flex gap-2 rounded-lg bg-muted/50 p-1"
        >
          {(
            [
              ['auto', 'Автоматично'],
              ['manual', 'Вручну'],
            ] as const
          ).map(([value, label]) => (
            <button
              key={value}
              type="button"
              role="radio"
              aria-checked={mode === value}
              onClick={() => setMode(value)}
              className={cn(
                'flex-1 rounded-md px-3 py-1.5 text-sm font-medium transition-colors',
                mode === value
                  ? 'bg-card text-foreground shadow-sm'
                  : 'text-muted-foreground hover:text-foreground',
              )}
            >
              {label}
            </button>
          ))}
        </div>

        <label className="flex items-start gap-2 text-sm">
          <input
            type="checkbox"
            checked={isBento}
            onChange={(event) => setIsBento(event.target.checked)}
            className="mt-0.5 size-4 accent-primary"
          />
          <span className="flex flex-col">
            <span className="font-medium">Bento</span>
            <span className="text-xs text-muted-foreground">
              Вечеря = обід наступного дня: готуєте подвійну порцію ввечері, наступного
              дня просто розігріваєте. Обіди заповнюються автоматично.
            </span>
          </span>
        </label>
      </section>

      {/*
        Parameters beside the preview, not above it. The design puts them in a fixed
        340px rail because the loop this screen exists for is "change one number, look
        again" — with the form stacked on top, every regeneration scrolled the result
        out of view. Below `lg` it stacks, where there is no room for two columns.
      */}
      <div className="grid items-start gap-6 lg:grid-cols-[340px_minmax(0,1fr)]">
        <section className="flex flex-col gap-4 rounded-xl bg-card p-4 sm:p-6">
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
            <Label htmlFor="kcal-min">Ккал на день{peopleSuffix}, мінімум</Label>
            <Input
              id="kcal-min"
              value={dailyKcalMin}
              onChange={(event) => setDailyKcalMin(event.target.value)}
              inputMode="numeric"
            />
          </div>

          <div className="flex flex-col gap-2">
            <Label htmlFor="kcal-max">Ккал на день{peopleSuffix}, максимум</Label>
            <Input
              id="kcal-max"
              value={dailyKcalMax}
              onChange={(event) => setDailyKcalMax(event.target.value)}
              inputMode="numeric"
            />
          </div>

          {/* Where the prefilled number came from. Without this the field reads as
              one person's target, and 3200 looks like a typo rather than a sum. */}
          {householdBand !== null && (
            <p className="text-xs text-muted-foreground sm:col-span-2">
              Сума норм:{' '}
              {people
                .filter((person) => person.min !== null || person.max !== null)
                .map((person) => {
                  const low = person.min ?? person.max;
                  const high = person.max ?? person.min;
                  return `${person.name} ${low}${low === high ? '' : `–${high}`}`;
                })
                .join(' + ')}{' '}
              = {householdBand.min}–{householdBand.max} ккал. Норми змінюються в{' '}
              <Link href="/settings" className="underline hover:text-foreground">
                налаштуваннях
              </Link>
              .
            </p>
          )}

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

        {/* Full width in the rail: it is the only action the column exists for. */}
        {mode === 'auto' && (
          <Button
            type="button"
            onClick={generate}
            disabled={isPending || dishCount === 0}
            className="w-full"
          >
            {isPending ? 'Складаю…' : preview === null ? 'Скласти меню' : 'Інший варіант'}
          </Button>
        )}

        {hasExistingMenu && (
          <p className="text-xs text-muted-foreground">
            На цей тиждень уже є меню. Збереження замінить його; зафіксовані слоти
            залишаться на місці.
          </p>
        )}
        </section>

      {/* Right column: whatever there is to look at. */}
      <div className="flex flex-col gap-4">
      {error !== null && (
        <p className="rounded-md bg-destructive/10 p-3 text-sm text-destructive">{error}</p>
      )}

      {mode === 'manual' && (
        <ManualMenuBuilder
          // Remounts on a parameter change so the draft is rebuilt against the new
          // week, meals or portion size instead of silently keeping stale slots.
          key={`${weekStart}|${enabledMeals.join(',')}|${servingsPerMeal}`}
          weekStart={weekStart}
          meals={enabledMeals}
          servingsPerMeal={Number(servingsPerMeal) || 2}
          params={buildParams()}
          band={{ min: Number(dailyKcalMin), max: Number(dailyKcalMax) }}
          people={people}
          isBento={isBento}
        />
      )}

      {mode === 'auto' && preview !== null && (
        <section className="flex flex-col gap-3">
          {/* Save lives with the result, not with the parameters: it commits what is
              on screen, and the design puts it where the eye already is. */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            {/* Named after the preview's own first day, not the form field: the field
                can be edited after generating, and the heading must describe what is
                actually on screen. */}
            <h2 className="font-display text-base font-medium">
              Прев&apos;ю{dates[0] === undefined ? '' : ` · ${formatWeekRange(dates[0])}`}
            </h2>
            <div className="flex gap-2">
              <Button type="button" variant="secondary" size="sm" onClick={generate} disabled={isPending}>
                Інший варіант
              </Button>
              <Button type="button" size="sm" onClick={save} disabled={isPending}>
                Зберегти меню
              </Button>
            </div>
          </div>

          {preview.unfilled.length > 0 && (
            <p className="rounded-md border border-dashed border-destructive/40 p-3 text-sm">
              Не вдалося заповнити {preview.unfilled.length} слотів — у каталозі
              забракло страв, які проходять обмеження. Спробуйте зменшити «не
              повторювати частіше» або розширити межі калорій.
            </p>
          )}

          {/* Two days abreast: seven stacked cards pushed the summary below the fold,
              and comparing neighbouring days is most of what reviewing a week is. */}
          <ul className="grid gap-2 xl:grid-cols-2">
            {dates.map((date, index) => {
              const daySlots = preview.slots.filter((slot) => slot.date === date);
              const total = preview.kcalByDate.find((entry) => entry.date === date)?.total ?? 0;

              return (
                <li key={date} className="rounded-xl bg-card p-3">
                  <div className="mb-2 flex flex-col gap-1">
                    <span className="font-display text-sm font-medium text-muted-foreground">
                      {WEEKDAY_SHORT_LABELS[index] ?? ''} {formatDayMonth(date)}
                    </span>
                    {/* Same readout as the saved week, so accepting a preview never
                        changes how the day's calories are described. */}
                    <KcalDayReadout
                      total={total}
                      band={{ min: Number(dailyKcalMin), max: Number(dailyKcalMax) }}
                      people={people}
                    />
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
                        {/* Words, not an em dash, and no calorie line for a slot that
                            holds nothing: "—" plus "невідомо" read as a broken row
                            rather than as an empty one. */}
                        <span className="block text-sm font-medium">
                          {slot.dishName ?? (
                            <span className="font-normal text-muted-foreground">
                              не заплановано
                            </span>
                          )}
                        </span>
                        {slot.dishName !== null && (
                          <span className="block text-xs text-muted-foreground">
                            {slot.isLeftover
                              ? 'залишки · готувати не треба'
                              : formatKcal(slot.kcalPerServing)}
                          </span>
                        )}
                      </li>
                    ))}
                  </ul>
                </li>
              );
            })}
          </ul>

          {/* What the week costs, stated once. The unknown-calorie note is the point:
              an incomplete total is a lower bound, and saying so beats a footnote. */}
          <div className="flex flex-wrap items-center gap-6 rounded-xl bg-card p-4 sm:p-5">
            <div>
              <div className="font-display text-2xl">{preview.distinctIngredients}</div>
              <div className="text-xs text-muted-foreground">інгредієнтів</div>
            </div>
            <div>
              <div className="font-display text-2xl tabular-nums">
                {Math.round(
                  preview.kcalByDate.reduce((sum, day) => sum + day.total, 0) /
                    Math.max(1, preview.kcalByDate.length),
                )}
              </div>
              <div className="text-xs text-muted-foreground">ккал / день у середньому</div>
            </div>
            <div>
              <div className="font-display text-2xl">{preview.coveredSlots}</div>
              <div className="text-xs text-muted-foreground">прийомів їжі із залишків</div>
            </div>
            {preview.slots.some(
              (slot) => slot.dishName !== null && slot.kcalPerServing === null,
            ) && (
              <p className="max-w-[34ch] text-xs text-muted-foreground sm:ml-auto">
                Для частини страв немає даних про калорійність — показані числа є
                мінімумом, не точною сумою.
              </p>
            )}
          </div>
        </section>
      )}
      </div>
      </div>
    </div>
  );
}
