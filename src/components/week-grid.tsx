import Link from 'next/link';

import { replaceSlotFormAction, toggleSlotLockFormAction } from '@/app/menu/actions';
import { KcalFigure } from '@/components/kcal-figure';
import { weekDates, type IsoDate } from '@/domain/dates';
import { computeDishKcal } from '@/domain/kcal';
import { MEAL_TYPES, type MealType, type MenuSlotWithDish } from '@/domain/types';
import { MEAL_TYPE_LABELS, WEEKDAY_SHORT_LABELS, formatCookTime } from '@/lib/labels';
import { cn } from '@/lib/utils';

/**
 * The week grid — the hero of the home page (SPEC §7: no marketing block, the grid
 * IS the product).
 *
 * A slot covered by leftovers gets its own visual treatment rather than a muted
 * version of a normal slot: the brief calls for it, and the information is
 * genuinely different — nothing needs cooking, and the food is already bought.
 */

const MENU_ID_FIELD = 'menuId';

type WeekGridProps = {
  readonly menuId: number | null;
  readonly weekStart: IsoDate;
  readonly slots: readonly MenuSlotWithDish[];
  readonly today: IsoDate;
  readonly kcalByDate: ReadonlyMap<IsoDate, number>;
};

function dayLabel(date: IsoDate, index: number): string {
  return `${WEEKDAY_SHORT_LABELS[index] ?? ''} ${Number(date.slice(8, 10))}`;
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
    <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1">
      {!slot.isLocked && slot.coveredBySlotId === null && (
        <form action={replaceSlotFormAction}>
          <input type="hidden" name={MENU_ID_FIELD} value={menuId} />
          <input type="hidden" name="date" value={slot.date} />
          <input type="hidden" name="mealType" value={slot.mealType} />
          <input type="hidden" name="seed" value={seed} />
          <button
            type="submit"
            className="text-xs text-primary underline underline-offset-2"
          >
            Інший варіант
          </button>
        </form>
      )}

      {slot.coveredBySlotId === null && (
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
      )}
    </div>
  );
}

function Slot({
  slot,
  menuId,
  sourceDate,
}: {
  readonly slot: MenuSlotWithDish | undefined;
  readonly menuId: number | null;
  readonly sourceDate: IsoDate | null;
}) {
  const isLeftover = slot?.coveredBySlotId !== null && slot?.coveredBySlotId !== undefined;

  return (
    <li
      className={cn(
        'flex flex-col rounded-md border px-3 py-2',
        isLeftover
          ? 'border-leftover/40 bg-leftover-surface'
          : 'border-transparent bg-muted/30',
      )}
    >
      <div className="flex items-baseline justify-between gap-2">
        <span className="text-xs font-medium text-muted-foreground">
          {MEAL_TYPE_LABELS[slot?.mealType ?? 'breakfast']}
        </span>
        {slot?.isLocked && (
          <span className="text-xs text-muted-foreground" title="Зафіксовано">
            зафіксовано
          </span>
        )}
      </div>

      {slot?.dish === null || slot === undefined ? (
        <span className="text-sm text-muted-foreground/70">—</span>
      ) : (
        <>
          <Link
            href={`/dishes/${slot.dish.id}`}
            className={cn(
              'text-sm font-medium hover:underline',
              isLeftover && 'text-leftover-foreground',
            )}
          >
            {slot.dish.name}
          </Link>

          <div className="mt-0.5 flex flex-wrap items-center gap-x-2 text-xs text-muted-foreground">
            {isLeftover ? (
              <span className="font-medium text-leftover-foreground">
                залишки{sourceDate === null ? '' : ` від ${Number(sourceDate.slice(8, 10))}-го`}
                {' · '}готувати не треба
              </span>
            ) : (
              <span>{formatCookTime(slot.dish.cookTimeMin)}</span>
            )}
            <KcalFigure kcal={computeDishKcal(slot.dish)} />
          </div>
        </>
      )}

      {menuId !== null && slot !== undefined && <SlotActions menuId={menuId} slot={slot} />}
    </li>
  );
}

export function WeekGrid({ menuId, weekStart, slots, today, kcalByDate }: WeekGridProps) {
  const dates = weekDates(weekStart);
  const byDateAndMeal = new Map(
    slots.map((slot) => [`${slot.date}|${slot.mealType}`, slot]),
  );
  const sourceDateById = new Map(slots.map((slot) => [slot.id, slot.date]));

  return (
    <section aria-label="Меню на тиждень" className="flex flex-col gap-3">
      {dates.map((date, index) => {
        const isToday = date === today;
        const dayTotal = kcalByDate.get(date) ?? 0;

        return (
          <article
            key={date}
            id={isToday ? 'today' : undefined}
            className={cn(
              'rounded-lg border bg-card p-3',
              isToday ? 'border-primary/60 ring-1 ring-primary/20' : 'border-border',
            )}
          >
            <header className="mb-2 flex items-baseline justify-between gap-2">
              <h3
                className={cn(
                  'font-display text-sm font-medium',
                  isToday ? 'text-primary' : 'text-muted-foreground',
                )}
              >
                {dayLabel(date, index)}
                {/* Leading space matters: without it the accessible name reads
                    "Вт 4сьогодні". */}
                {isToday && <span className="ml-2 text-xs"> · сьогодні</span>}
              </h3>
              {dayTotal > 0 && (
                <span className="text-xs text-muted-foreground">
                  {Math.round(dayTotal)} ккал
                </span>
              )}
            </header>

            <ul className="grid gap-2 sm:grid-cols-3">
              {MEAL_TYPES.map((mealType: MealType) => {
                const slot = byDateAndMeal.get(`${date}|${mealType}`);
                const sourceDate =
                  slot?.coveredBySlotId === null || slot?.coveredBySlotId === undefined
                    ? null
                    : sourceDateById.get(slot.coveredBySlotId) ?? null;

                return (
                  <Slot
                    key={mealType}
                    slot={slot ?? undefined}
                    menuId={menuId}
                    sourceDate={sourceDate}
                  />
                );
              })}
            </ul>
          </article>
        );
      })}
    </section>
  );
}
