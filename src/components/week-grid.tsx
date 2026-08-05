import Link from 'next/link';

import { replaceSlotFormAction, toggleSlotLockFormAction } from '@/app/menu/actions';
import { DishImage } from '@/components/dish-image';
import { KcalDayReadout } from '@/components/kcal-day-readout';
import { KcalFigure } from '@/components/kcal-figure';
import { isoWeekday, weekDates, type IsoDate } from '@/domain/dates';
import { computeDishKcal } from '@/domain/kcal';
import type { PersonKcalBand } from '@/domain/kcal-targets';
import { MEAL_TYPES, type MealType, type MenuSlotWithDish } from '@/domain/types';
import { MEAL_TYPE_LABELS, WEEKDAY_SHORT_LABELS, formatCookTime } from '@/lib/labels';
import { cn } from '@/lib/utils';

/**
 * The week grid — the hero of the home page (SPEC §7: no marketing block, the grid
 * IS the product).
 *
 * The leftovers relationship is drawn as a chain rather than implied. A slot that
 * feeds later meals carries a solid ember rule and says how many meals it covers;
 * each covered slot carries a dashed ember rule and points back at the day it came
 * from. SPEC §5 calls this pass the biggest real-world saving in the app and §7
 * requires the state to read differently at a glance — so it gets structure, not
 * just a tint.
 */

const MENU_ID_FIELD = 'menuId';

type WeekGridProps = {
  readonly menuId: number | null;
  readonly weekStart: IsoDate;
  readonly slots: readonly MenuSlotWithDish[];
  readonly today: IsoDate;
  readonly kcalByDate: ReadonlyMap<IsoDate, number>;
  /** Generation targets, so the band meter has something to measure against. */
  readonly kcalTarget: { readonly min: number; readonly max: number };
  /** Whose day this is, so a household total can be read per person. */
  readonly people: readonly PersonKcalBand[];
};

function weekdayLabel(date: IsoDate): string {
  return WEEKDAY_SHORT_LABELS[isoWeekday(date) - 1] ?? '';
}

function dayNumber(date: IsoDate): number {
  return Number(date.slice(8, 10));
}

/** How many meals one cooking session feeds, in Ukrainian. */
function mealsCoveredLabel(coveredCount: number): string {
  const total = coveredCount + 1;
  return total >= 5 ? `готуємо на ${total} прийомів` : `готуємо на ${total} прийоми`;
}

function SlotActions({
  menuId,
  slot,
}: {
  readonly menuId: number;
  readonly slot: MenuSlotWithDish;
}) {
  // A seed derived from the slot keeps repeated presses from redrawing the same
  // dish, without needing any client state.
  const seed = slot.id * 7919 + slot.date.charCodeAt(9);

  return (
    <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1">
      {!slot.isLocked && (
        <form action={replaceSlotFormAction}>
          <input type="hidden" name={MENU_ID_FIELD} value={menuId} />
          <input type="hidden" name="date" value={slot.date} />
          <input type="hidden" name="mealType" value={slot.mealType} />
          <input type="hidden" name="seed" value={seed} />
          <button
            type="submit"
            className="text-xs font-medium text-primary underline underline-offset-2"
          >
            Інший варіант
          </button>
        </form>
      )}

      <form action={toggleSlotLockFormAction}>
        <input type="hidden" name={MENU_ID_FIELD} value={menuId} />
        <input type="hidden" name="date" value={slot.date} />
        <input type="hidden" name="mealType" value={slot.mealType} />
        <input type="hidden" name="isLocked" value={String(!slot.isLocked)} />
        <button
          type="submit"
          className="text-xs text-muted-foreground underline underline-offset-2"
        >
          {slot.isLocked ? 'Зняти фіксацію' : 'Зафіксувати'}
        </button>
      </form>
    </div>
  );
}

function Slot({
  slot,
  menuId,
  sourceDate,
  coveredCount,
}: {
  readonly slot: MenuSlotWithDish | undefined;
  readonly menuId: number | null;
  readonly sourceDate: IsoDate | null;
  readonly coveredCount: number;
}) {
  const isLeftover = slot?.coveredBySlotId != null;
  const isSource = coveredCount > 0;

  return (
    <li
      className={cn(
        'flex flex-col rounded-md px-3 py-2.5',
        // The chain: solid rule where cooking happens, dashed where it is reheated.
        isLeftover && 'border-l-2 border-dashed border-leftover bg-leftover-surface',
        isSource && 'border-l-2 border-leftover bg-card',
        !isLeftover && !isSource && 'bg-muted/30',
      )}
    >
      <div className="flex items-baseline justify-between gap-2">
        <span className="text-xs font-medium tracking-wide text-muted-foreground">
          {MEAL_TYPE_LABELS[slot?.mealType ?? 'breakfast']}
        </span>
        {slot?.isLocked === true && (
          <span className="text-xs text-muted-foreground">зафіксовано</span>
        )}
      </div>

      {slot?.dish == null ? (
        // Words, not an em dash: "—" carries no meaning for a screen reader, and
        // at 70% opacity it measured 2.87:1, below AA.
        <span className="text-sm text-muted-foreground">не заплановано</span>
      ) : (
        <>
          <div className="flex items-start gap-2">
            {/* Dimmed on a leftover slot: the picture then reads as "the same food,
                already made" rather than as another thing to cook. */}
            <DishImage src={slot.dish.imageUrl} size="sm" isDimmed={isLeftover} />
            <Link
              href={`/dishes/${slot.dish.id}`}
              className={cn(
                'text-sm font-medium leading-snug hover:underline',
                isLeftover && 'text-leftover-foreground',
              )}
            >
              {slot.dish.name}
            </Link>
          </div>

          <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-muted-foreground">
            {isLeftover ? (
              <span className="font-medium text-leftover-foreground">
                ↳ залишки{sourceDate === null ? '' : ` від ${weekdayLabel(sourceDate)}`} ·
                розігріти
              </span>
            ) : (
              <>
                <span className="tabular-nums">{formatCookTime(slot.dish.cookTimeMin)}</span>
                {isSource && (
                  <span className="font-medium text-leftover-foreground">
                    · {mealsCoveredLabel(coveredCount)}
                  </span>
                )}
              </>
            )}
            <KcalFigure kcal={computeDishKcal(slot.dish)} className="tabular-nums" />
          </div>
        </>
      )}

      {menuId !== null && slot !== undefined && slot.coveredBySlotId === null && (
        <SlotActions menuId={menuId} slot={slot} />
      )}
    </li>
  );
}

export function WeekGrid({
  menuId,
  weekStart,
  slots,
  today,
  kcalByDate,
  kcalTarget,
  people,
}: WeekGridProps) {
  const dates = weekDates(weekStart);
  const byDateAndMeal = new Map(
    slots.map((slot) => [`${slot.date}|${slot.mealType}`, slot]),
  );
  const sourceDateById = new Map(slots.map((slot) => [slot.id, slot.date]));

  // How many later meals each cooking session feeds.
  const coveredCountBySlotId = new Map<number, number>();
  for (const slot of slots) {
    if (slot.coveredBySlotId === null) continue;
    coveredCountBySlotId.set(
      slot.coveredBySlotId,
      (coveredCountBySlotId.get(slot.coveredBySlotId) ?? 0) + 1,
    );
  }

  const leftoverSlots = slots.filter((slot) => slot.coveredBySlotId !== null).length;

  return (
    <section aria-label="Меню на тиждень" className="flex flex-col gap-3">
      {dates.map((date) => {
        const isToday = date === today;
        const dayTotal = kcalByDate.get(date) ?? 0;
        const daySlots = MEAL_TYPES.map((mealType) =>
          byDateAndMeal.get(`${date}|${mealType}`),
        );
        // A day containing a dish with unknown calories has a total that is only a
        // lower bound; the meter must not pretend otherwise.
        const isDayComplete = daySlots.every(
          (slot) => slot?.dish == null || computeDishKcal(slot.dish).isComplete,
        );
        // Reheated rather than cooked, so the bar can show what the day costs in
        // kitchen work and not only in calories.
        const leftoverKcal = daySlots.reduce((sum, slot) => {
          if (slot?.dish == null || slot.coveredBySlotId === null) return sum;
          return sum + (computeDishKcal(slot.dish).perServing ?? 0);
        }, 0);

        return (
          <article
            key={date}
            id={isToday ? 'today' : undefined}
            className={cn(
              'rounded-xl border bg-card p-3 sm:p-4',
              isToday ? 'border-primary/60 ring-1 ring-primary/20' : 'border-border',
            )}
          >
            <header className="mb-3 flex flex-col gap-1.5">
              <div className="flex items-baseline justify-between gap-2">
                <h3
                  className={cn(
                    'font-display text-sm font-medium',
                    isToday ? 'text-primary' : 'text-muted-foreground',
                  )}
                >
                  <span className="tabular-nums">
                    {weekdayLabel(date)} {dayNumber(date)}
                  </span>
                  {isToday && <span className="ml-2 text-xs"> · сьогодні</span>}
                </h3>
              </div>

              {dayTotal > 0 && (
                <KcalDayReadout
                  total={dayTotal}
                  band={kcalTarget}
                  isComplete={isDayComplete}
                  leftoverKcal={leftoverKcal}
                  people={people}
                />
              )}
            </header>

            <ul className="grid gap-2 sm:grid-cols-3">
              {MEAL_TYPES.map((mealType: MealType) => {
                const slot = byDateAndMeal.get(`${date}|${mealType}`);
                const sourceDate =
                  slot?.coveredBySlotId == null
                    ? null
                    : sourceDateById.get(slot.coveredBySlotId) ?? null;

                return (
                  <Slot
                    key={mealType}
                    slot={slot ?? undefined}
                    menuId={menuId}
                    sourceDate={sourceDate}
                    coveredCount={
                      slot === undefined ? 0 : coveredCountBySlotId.get(slot.id) ?? 0
                    }
                  />
                );
              })}
            </ul>
          </article>
        );
      })}

      {/* The design's legend. Worth the row: the olive surfaces mean something
          specific, and a swatch says it once instead of every slot repeating it. */}
      {leftoverSlots > 0 && (
        <p className="flex flex-wrap items-center gap-x-5 gap-y-1 text-xs text-muted-foreground">
          <span className="flex items-center gap-2">
            <span
              aria-hidden="true"
              className="size-2.5 rounded-[3px] bg-leftover-surface ring-1 ring-leftover/60"
            />
            залишки — тільки розігріти
          </span>
          <span>
            {leftoverSlots}{' '}
            {leftoverSlots === 1 ? 'прийом' : leftoverSlots < 5 ? 'прийоми' : 'прийомів'} їжі
            без готування
          </span>
        </p>
      )}
    </section>
  );
}
