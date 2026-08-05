import Link from 'next/link';

import { DishImage } from '@/components/dish-image';
import { KcalMeter } from '@/components/kcal-meter';
import type { IsoDate } from '@/domain/dates';
import { computeDishKcal } from '@/domain/kcal';
import type { KcalBand } from '@/domain/kcal-targets';
import {
  MEAL_TYPES,
  type MealType,
  type MenuSlotWithDish,
  type MenuStatus,
} from '@/domain/types';
import { MEAL_TYPE_LABELS, formatCookTime } from '@/lib/labels';
import { cn } from '@/lib/utils';

/**
 * Today, given the most room on the page.
 *
 * SPEC §7 asks the page to answer "what are we cooking today" at a glance, and the
 * design answers it with three side-by-side cards rather than a list: a picture and a
 * cooking time are what someone actually scans at 7am, and a list of three rows buries
 * both behind alignment.
 *
 * The calorie row underneath is the day's whole story in one line — how much, split
 * into cooked and reheated, against the target.
 */

const STATUS_LABELS: Readonly<Record<MenuStatus, string>> = {
  draft: 'чернетка',
  approved: 'погоджено',
  archived: 'в архіві',
};

/**
 * "понеділок, 10 серпня".
 *
 * Local to this component because it is the only place a full date is spelled out —
 * everywhere else uses the short weekday. `uk-UA` puts the month in the genitive,
 * which is what Ukrainian needs after a day number.
 */
function formatLongDate(date: IsoDate): string {
  return new Intl.DateTimeFormat('uk-UA', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    timeZone: 'UTC',
  }).format(new Date(`${date}T00:00:00Z`));
}

export type TodayPanelProps = {
  readonly date: IsoDate;
  readonly slots: readonly MenuSlotWithDish[];
  readonly sourceDateById: ReadonlyMap<number, string>;
  readonly status: MenuStatus;
  readonly band: KcalBand;
  /** Everything eaten today, across everyone — the same basis as the band. */
  readonly total: number;
  readonly leftoverKcal: number;
  readonly isComplete: boolean;
};

export function TodayPanel({
  date,
  slots,
  sourceDateById,
  status,
  band,
  total,
  leftoverKcal,
  isComplete,
}: TodayPanelProps) {
  return (
    <section
      aria-label="Що готуємо сьогодні"
      className="flex flex-col gap-4 rounded-xl bg-card p-4 shadow-md sm:p-6"
    >
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="font-display text-lg sm:text-xl">Сьогодні · {formatLongDate(date)}</h2>
        <span className="pill bg-accent px-2.5 py-0.5 text-xs text-accent-foreground">
          {STATUS_LABELS[status]}
        </span>
      </div>

      <ul className="grid gap-3 sm:grid-cols-3">
        {MEAL_TYPES.map((mealType: MealType) => {
          const slot = slots.find((candidate) => candidate.mealType === mealType);
          const isLeftover = slot?.coveredBySlotId != null;
          const sourceDate =
            slot?.coveredBySlotId == null
              ? null
              : (sourceDateById.get(slot.coveredBySlotId) ?? null);
          const kcal = slot?.dish == null ? null : computeDishKcal(slot.dish);

          return (
            <li
              key={mealType}
              className={cn(
                'flex gap-3 rounded-[22px] p-4',
                isLeftover ? 'bg-leftover-surface' : 'bg-background',
              )}
            >
              {/* 64px: the design's today card sits between the placeholder spec's
                  40 and 80, so this one size comes from the call site. */}
              <DishImage
                src={slot?.dish?.imageUrl ?? null}
                alt={slot?.dish?.name ?? ''}
                size="md"
                isDimmed={isLeftover}
                className="size-16 rounded-[18px]"
              />

              <div className="flex min-w-0 flex-col">
                <span
                  className={cn(
                    'text-[11px] uppercase tracking-[0.08em]',
                    isLeftover ? 'text-leftover-foreground' : 'text-muted-foreground',
                  )}
                >
                  {MEAL_TYPE_LABELS[mealType]}
                </span>

                {slot?.dish == null ? (
                  <span className="mt-1 text-sm text-muted-foreground">не заплановано</span>
                ) : (
                  <>
                    <Link
                      href={`/dishes/${slot.dish.id}`}
                      className="mt-1 font-display text-base leading-snug hover:underline sm:text-lg"
                    >
                      {slot.dish.name}
                    </Link>
                    <span
                      className={cn(
                        'mt-0.5 text-xs',
                        isLeftover ? 'text-leftover-foreground' : 'text-muted-foreground',
                      )}
                    >
                      {isLeftover ? (
                        <>
                          залишки
                          {sourceDate === null
                            ? ''
                            : ` від ${Number(sourceDate.slice(8, 10))}-го`}{' '}
                          · тільки розігріти
                        </>
                      ) : (
                        <>
                          {formatCookTime(slot.dish.cookTimeMin)}
                          {kcal?.perServing != null && <> · {Math.round(kcal.perServing)} ккал</>}
                          {slot.servings > 2 && <> · {slot.servings} порцій</>}
                        </>
                      )}
                    </span>
                  </>
                )}
              </div>
            </li>
          );
        })}
      </ul>

      {total > 0 && (
        <div className="flex items-center gap-4 border-t border-border pt-4">
          <span className="whitespace-nowrap text-xs text-muted-foreground">
            День · {isComplete ? '' : '≥ '}
            {Math.round(total)} ккал
          </span>
          <KcalMeter
            total={total}
            min={band.min}
            max={band.max}
            leftoverKcal={leftoverKcal}
            isComplete={isComplete}
            className="flex-1"
          />
          <span className="whitespace-nowrap text-xs text-muted-foreground">
            ціль {Math.round(band.min)}–{Math.round(band.max)}
          </span>
        </div>
      )}
    </section>
  );
}
