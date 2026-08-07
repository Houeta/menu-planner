import Link from 'next/link';

import { DishImage } from '@/components/dish-image';
import { isoWeekday, weekDates, type IsoDate } from '@/domain/dates';
import { computeDishKcal } from '@/domain/kcal';
import { MEAL_TYPES, type MealType, type MenuSlotWithDish } from '@/domain/types';
import { MEAL_TYPE_LABELS, WEEKDAY_SHORT_LABELS, formatWeekTitle } from '@/lib/labels';
import { cn } from '@/lib/utils';

/**
 * The whole week as one matrix: meals down, days across.
 *
 * This is the design's answer to "show me the week", and it is a genuinely different
 * question from "show me a day". Reading down a column tells you what Tuesday looks
 * like; reading across a row tells you that three lunches running are the same pot of
 * borscht. The stacked day cards this app used before could only answer the first.
 *
 * Desktop only, and not as an adaptation: seven columns cannot be read at 375px, so
 * `WeekGrid` keeps the day-by-day layout below `lg`, where a phone actually lives.
 */

export type WeekMatrixProps = {
  readonly weekStart: IsoDate;
  readonly slots: readonly MenuSlotWithDish[];
  readonly today: IsoDate;
};

export function WeekMatrix({ weekStart, slots, today }: WeekMatrixProps) {
  const dates = weekDates(weekStart);
  const byDateAndMeal = new Map(slots.map((slot) => [`${slot.date}|${slot.mealType}`, slot]));
  // The month lives in the heading because the columns cannot hold it: seven of them
  // leave room for "Пн 3" and nothing more.
  const title = formatWeekTitle(weekStart);

  return (
    <section aria-label={title} className="flex flex-col gap-3">
      <h2 className="font-display text-lg sm:text-xl">{title}</h2>

      <div className="grid grid-cols-[6rem_repeat(7,minmax(0,1fr))] gap-2">
        {/* Corner cell: the row labels need a header slot to sit under. */}
        <div />
        {dates.map((date) => {
          const isToday = date === today;
          return (
            <div
              key={date}
              className={cn(
                'text-center text-[11px] uppercase tracking-[0.08em]',
                isToday ? 'font-semibold text-primary' : 'text-muted-foreground',
              )}
            >
              {WEEKDAY_SHORT_LABELS[isoWeekday(date) - 1] ?? ''} {Number(date.slice(8, 10))}
            </div>
          );
        })}

        {MEAL_TYPES.map((mealType: MealType) => (
          <MealRow
            key={mealType}
            mealType={mealType}
            dates={dates}
            byDateAndMeal={byDateAndMeal}
            today={today}
          />
        ))}
      </div>
    </section>
  );
}

function MealRow({
  mealType,
  dates,
  byDateAndMeal,
  today,
}: {
  readonly mealType: MealType;
  readonly dates: readonly IsoDate[];
  readonly byDateAndMeal: ReadonlyMap<string, MenuSlotWithDish>;
  readonly today: IsoDate;
}) {
  return (
    <>
      <div className="flex items-center text-xs text-muted-foreground">
        {MEAL_TYPE_LABELS[mealType]}
      </div>

      {dates.map((date) => {
        const slot = byDateAndMeal.get(`${date}|${mealType}`);
        const isToday = date === today;

        if (slot?.dish == null) {
          return (
            <div
              key={date}
              className={cn(
                'grid place-items-center rounded-2xl border-2 border-dashed border-input p-2.5',
                'text-center text-xs text-muted-foreground',
                isToday && 'border-primary/50',
              )}
            >
              не заплановано
            </div>
          );
        }

        const isLeftover = slot.coveredBySlotId !== null;
        const kcal = computeDishKcal(slot.dish);

        return (
          <Link
            key={date}
            href={`/dishes/${slot.dish.id}`}
            className={cn(
              'flex items-center gap-2 rounded-2xl p-2 text-xs leading-tight transition-colors',
              isLeftover
                ? 'bg-leftover-surface text-leftover-foreground hover:bg-leftover/25'
                : 'bg-card hover:bg-secondary',
              isToday && 'ring-1 ring-primary/40',
            )}
          >
            <DishImage
              src={slot.dish.imageUrl}
              size="sm"
              isDimmed={isLeftover}
              className="size-[30px] rounded-[10px]"
            />
            <span className="min-w-0 flex-1">
              <span className="line-clamp-2">{slot.dish.name}</span>
              <span
                className={cn(
                  'mt-1 block text-[11px]',
                  isLeftover ? 'text-leftover-foreground' : 'text-muted-foreground',
                )}
              >
                {isLeftover
                  ? 'залишки'
                  : [
                      kcal.perServing === null ? null : Math.round(kcal.perServing),
                      slot.servings > 2 ? `${slot.servings} порц.` : null,
                    ]
                      .filter((part) => part !== null)
                      .join(' · ')}
              </span>
            </span>
          </Link>
        );
      })}
    </>
  );
}
