'use client';

import { useRouter } from 'next/navigation';
import { useState, useTransition } from 'react';

import {
  saveManualMenuAction,
  slotCandidatesAction,
  type ManualSlotPayload,
} from '@/app/menu/actions';
import { DishImage } from '@/components/dish-image';
import { KcalDayReadout } from '@/components/kcal-day-readout';
import { Button } from '@/components/ui/button';
import { weekDates, type IsoDate } from '@/domain/dates';
import type { PlannedSlot } from '@/domain/generator/types';
import type { KcalBand, PersonKcalBand } from '@/domain/kcal-targets';
import {
  applyBento,
  emptyWeek,
  isBentoEditable,
  type CandidateWarning,
  type SlotCandidate,
} from '@/domain/manual';
import type { MealType } from '@/domain/types';
import {
  MEAL_TYPE_LABELS,
  WEEKDAY_SHORT_LABELS,
  formatCookTime,
  formatDayMonth,
  formatLongDate,
} from '@/lib/labels';
import { cn } from '@/lib/utils';

/**
 * Assembling a week by hand (item 1), with scoring and a live calorie bar (item 7).
 *
 * The design problem this solves: choosing 21 meals out of a catalogue is only
 * pleasant if the app says which choices go together. So every picker is ranked by
 * the same score the generator uses, the shared-ingredient count is stated outright,
 * and the day's calorie bar moves as dishes are chosen — the feedback loop IS the
 * feature, not the list.
 *
 * Bento mode (items 3 and 5) is the other half: pick a dinner and tomorrow's lunch
 * fills itself in, dimmed, because it is the same pot reheated. Those lunches are not
 * editable — editing them independently is exactly what the mode rules out.
 */

/** Share of the best score above which a dish is worth pointing at, not just listing. */
const STRONG_SCORE = 0.75;

const WARNING_LABELS: Readonly<Record<CandidateWarning, string>> = {
  repeats_too_soon: 'нещодавно було',
  slow_to_cook: 'довго готувати',
  unknown_kcal: 'ккал невідомі',
};

/** What the grid needs to render a chosen dish, remembered as it is picked. */
type DishMeta = {
  readonly name: string;
  readonly imageUrl: string | null;
  readonly kcalPerServing: number | null;
};

export type ManualMenuBuilderProps = {
  readonly weekStart: IsoDate;
  readonly meals: readonly MealType[];
  readonly servingsPerMeal: number;
  /** Whatever the parameter form currently holds; sent with every request. */
  readonly params: unknown;
  readonly band: KcalBand;
  readonly people: readonly PersonKcalBand[];
  readonly isBento: boolean;
};

type OpenPicker = {
  readonly date: IsoDate;
  readonly mealType: MealType;
};

export function ManualMenuBuilder({
  weekStart,
  meals,
  servingsPerMeal,
  params,
  band,
  people,
  isBento,
}: ManualMenuBuilderProps) {
  const router = useRouter();
  const dates = weekDates(weekStart);

  const [slots, setSlots] = useState<readonly PlannedSlot[]>(() =>
    emptyWeek(weekStart, meals, servingsPerMeal),
  );
  // Remembered per dish rather than refetched: the picker's candidate list is
  // replaced every time it opens, and the grid must keep showing what was chosen.
  const [dishMeta, setDishMeta] = useState<ReadonlyMap<number, DishMeta>>(new Map());
  const [picker, setPicker] = useState<OpenPicker | null>(null);
  const [candidates, setCandidates] = useState<readonly SlotCandidate[] | null>(null);
  const [isLoading, startLoading] = useTransition();
  const [isSaving, startSaving] = useTransition();
  const [error, setError] = useState<string | null>(null);

  // Bento is applied to what is displayed rather than stored separately, so the grid
  // and the week that gets saved cannot disagree about which lunch is leftovers.
  const view = isBento ? applyBento(slots, dates) : slots;

  const metaOf = (dishId: number): DishMeta =>
    dishMeta.get(dishId) ?? {
      name: `Страва #${dishId}`,
      imageUrl: null,
      kcalPerServing: null,
    };

  function openPicker(date: IsoDate, mealType: MealType): void {
    setPicker({ date, mealType });
    setCandidates(null);
    setError(null);

    startLoading(async () => {
      const result = await slotCandidatesAction({
        params,
        slots: toPayload(view),
        date,
        mealType,
      });
      if (result.ok) {
        setCandidates(result.data);
        return;
      }
      setError(result.error.message);
    });
  }

  function choose(dishId: number | null): void {
    if (picker === null) return;
    const target = picker;

    const candidate =
      dishId === null ? undefined : candidates?.find((entry) => entry.dishId === dishId);
    if (candidate !== undefined) {
      setDishMeta((current) =>
        new Map(current).set(candidate.dishId, {
          name: candidate.name,
          imageUrl: candidate.imageUrl,
          kcalPerServing: candidate.kcalPerServing,
        }),
      );
    }

    setSlots((current) =>
      current.map((slot) =>
        slot.date === target.date && slot.mealType === target.mealType
          ? { ...slot, dishId }
          : slot,
      ),
    );
    setPicker(null);
    setCandidates(null);
  }

  function save(): void {
    setError(null);
    startSaving(async () => {
      const result = await saveManualMenuAction({ params, slots: toPayload(view) });
      if (result.ok) {
        router.push('/');
        return;
      }
      setError(result.error.message);
    });
  }

  const filled = view.filter((slot) => slot.dishId !== null).length;

  return (
    <section className="flex flex-col gap-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <p className="text-sm text-muted-foreground">
          Заповнено {filled} з {view.length}
          {isBento && ' · обіди беруться з вечері попереднього дня'}
        </p>
        <Button size="sm" onClick={save} disabled={isSaving || filled === 0}>
          {isSaving ? 'Зберігаю…' : 'Зберегти меню'}
        </Button>
      </div>

      {error !== null && <p className="text-sm text-destructive">{error}</p>}

      {picker !== null && (
        <CandidatePicker
          date={picker.date}
          mealType={picker.mealType}
          candidates={candidates}
          isLoading={isLoading}
          onChoose={choose}
          onCancel={() => {
            setPicker(null);
            setCandidates(null);
          }}
        />
      )}

      <ul className="flex flex-col gap-3">
        {dates.map((date, dayIndex) => {
          const daySlots = view.filter((slot) => slot.date === date);

          // Servings, not one portion: this total is the household's day, which is
          // what the band is expressed in.
          const dayKcal = daySlots.reduce((sum, slot) => {
            if (slot.dishId === null) return sum;
            return sum + (metaOf(slot.dishId).kcalPerServing ?? 0) * slot.servings;
          }, 0);
          const isDayComplete = daySlots.every(
            (slot) => slot.dishId === null || metaOf(slot.dishId).kcalPerServing !== null,
          );

          return (
            <li key={date} className="rounded-xl border border-border bg-card p-3">
              <div className="mb-2 flex flex-col gap-1">
                <span className="font-display text-sm font-medium text-muted-foreground">
                  {WEEKDAY_SHORT_LABELS[dayIndex] ?? ''} {formatDayMonth(date)}
                </span>
                {/* The bar item 7 asks for: it fills against the min/max entered in
                    the form above, and moves the moment a dish is chosen. */}
                {dayKcal > 0 && (
                  <KcalDayReadout
                    total={dayKcal}
                    band={band}
                    isComplete={isDayComplete}
                    people={people}
                  />
                )}
              </div>

              <ul className="grid gap-2 sm:grid-cols-3">
                {meals.map((mealType) => {
                  const slot = daySlots.find((entry) => entry.mealType === mealType);
                  if (slot === undefined) return null;

                  const isLeftover = slot.coveredBySlotKey !== null;
                  const editable = !isBento || isBentoEditable(date, mealType, dates);

                  return (
                    <li
                      key={mealType}
                      className={cn(
                        'flex flex-col gap-1 rounded-md px-3 py-2',
                        isLeftover
                          ? 'border-l-2 border-dashed border-leftover bg-leftover-surface'
                          : 'bg-muted/30',
                      )}
                    >
                      <span className="text-xs font-medium tracking-wide text-muted-foreground">
                        {MEAL_TYPE_LABELS[mealType]}
                      </span>

                      {slot.dishId === null ? (
                        editable ? (
                          <button
                            type="button"
                            onClick={() => openPicker(date, mealType)}
                            className="self-start text-sm font-medium text-primary hover:underline"
                          >
                            + вибрати
                          </button>
                        ) : (
                          <span className="text-sm text-muted-foreground">
                            з вечері {WEEKDAY_SHORT_LABELS[dayIndex - 1] ?? 'попереднього дня'}
                          </span>
                        )
                      ) : (
                        <div className="flex items-start gap-2">
                          {/* Dimmer on a bento lunch — item 5: the same food, already
                              made, must not read as another thing to cook. */}
                          <DishImage
                            src={metaOf(slot.dishId).imageUrl}
                            size="sm"
                            isDimmed={isLeftover}
                          />
                          <div className="flex min-w-0 flex-col">
                            <span
                              className={cn(
                                'text-sm font-medium leading-snug',
                                isLeftover && 'text-leftover-foreground',
                              )}
                            >
                              {metaOf(slot.dishId).name}
                            </span>
                            {isLeftover ? (
                              <span className="text-xs font-medium text-leftover-foreground">
                                ↳ розігріти
                              </span>
                            ) : (
                              <button
                                type="button"
                                onClick={() => openPicker(date, mealType)}
                                className="self-start text-xs text-muted-foreground hover:underline"
                              >
                                змінити
                              </button>
                            )}
                          </div>
                        </div>
                      )}
                    </li>
                  );
                })}
              </ul>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

/** Ranked dishes for one slot, with the score made visible. */
function CandidatePicker({
  date,
  mealType,
  candidates,
  isLoading,
  onChoose,
  onCancel,
}: {
  readonly date: IsoDate;
  readonly mealType: MealType;
  readonly candidates: readonly SlotCandidate[] | null;
  readonly isLoading: boolean;
  readonly onChoose: (dishId: number | null) => void;
  readonly onCancel: () => void;
}) {
  // Relative to the best option: the absolute score means nothing to a person, the
  // comparison between two dishes is the whole message.
  const best = candidates?.[0]?.score.total ?? 1;

  return (
    <div className="rounded-xl border border-primary/40 bg-card p-3">
      <div className="mb-3 flex items-baseline justify-between gap-2">
        {/* Spelled out in full here: the picker covers the grid, so the day it is
            about is no longer on screen to infer from. */}
        <h3 className="font-display text-sm font-medium">
          {MEAL_TYPE_LABELS[mealType]} · {formatLongDate(date)}
        </h3>
        <div className="flex items-center gap-1">
          <Button variant="ghost" size="sm" onClick={() => onChoose(null)}>
            Очистити
          </Button>
          <Button variant="ghost" size="sm" onClick={onCancel}>
            Закрити
          </Button>
        </div>
      </div>

      {isLoading || candidates === null ? (
        <p className="text-sm text-muted-foreground">Рахую, що краще пасує…</p>
      ) : candidates.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          Немає страв, які подаються на {MEAL_TYPE_LABELS[mealType].toLowerCase()}.
        </p>
      ) : (
        <ul className="flex max-h-96 flex-col gap-1 overflow-y-auto">
          {candidates.map((candidate) => {
            const share = best <= 0 ? 0 : Math.max(0, candidate.score.total / best);
            const isStrong = share >= STRONG_SCORE;

            return (
              <li key={candidate.dishId}>
                <button
                  type="button"
                  onClick={() => onChoose(candidate.dishId)}
                  className={cn(
                    'flex w-full items-center gap-3 rounded-md px-2 py-2 text-left transition-colors hover:bg-muted',
                    // The highlight item 7 asks for: dishes reusing this week's
                    // ingredients are the ones worth noticing first.
                    isStrong && 'bg-primary/5 ring-1 ring-primary/30',
                  )}
                >
                  <DishImage src={candidate.imageUrl} size="sm" />

                  <span className="flex min-w-0 flex-1 flex-col">
                    <span className="truncate text-sm font-medium">{candidate.name}</span>

                    <span className="flex flex-wrap items-center gap-x-2 text-xs text-muted-foreground">
                      <span className="tabular-nums">
                        {formatCookTime(candidate.cookTimeMin)}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className="tabular-nums">
                        {candidate.kcalPerServing === null
                          ? 'ккал невідомі'
                          : `${Math.round(candidate.kcalPerServing)} ккал/порція`}
                      </span>
                      {candidate.sharedIngredients > 0 && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="font-medium text-primary">
                            {candidate.sharedIngredients} спільних інгр.
                          </span>
                        </>
                      )}
                      {candidate.warnings.map((warning) => (
                        <span key={warning} className="text-muted-foreground">
                          · {WARNING_LABELS[warning]}
                        </span>
                      ))}
                    </span>

                    <span
                      aria-hidden="true"
                      className="mt-1 block h-1 w-full overflow-hidden rounded-full bg-muted"
                    >
                      <span
                        className={cn(
                          'block h-full rounded-full',
                          isStrong ? 'bg-primary' : 'bg-muted-foreground/40',
                        )}
                        style={{ width: `${Math.min(100, share * 100)}%` }}
                      />
                    </span>
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

function toPayload(slots: readonly PlannedSlot[]): readonly ManualSlotPayload[] {
  return slots.map((slot) => ({
    date: slot.date,
    mealType: slot.mealType,
    dishId: slot.dishId,
    servings: slot.servings,
    coveredBySlotKey: slot.coveredBySlotKey,
    isLocked: slot.isLocked,
  }));
}
