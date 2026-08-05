import Link from 'next/link';

import { KcalFigure } from '@/components/kcal-figure';
import { Button } from '@/components/ui/button';
import { WeekGrid } from '@/components/week-grid';
import { startOfWeek } from '@/domain/dates';
import { computeDishKcal } from '@/domain/kcal';
import { personBandOf } from '@/domain/kcal-targets';
import { MEAL_TYPES, type MenuSlotWithDish } from '@/domain/types';
import { today } from '@/lib/clock';
import { MEAL_TYPE_LABELS, formatCookTime } from '@/lib/labels';
import { getCurrentMenu } from '@/services/menus';
import { listDishes } from '@/services/dishes';
import { listUsers } from '@/services/users';

/**
 * Home: this week's plan.
 *
 * SPEC §7 is explicit that the grid itself is the hero — no marketing block — and
 * that the page's job is answering "what are we cooking today" at a glance. So
 * today's three meals come first, then the full week.
 */

type SearchParams = Promise<{ readonly error?: string }>;

function TodayCard({
  slots,
  sourceDateById,
}: {
  readonly slots: readonly MenuSlotWithDish[];
  readonly sourceDateById: ReadonlyMap<number, string>;
}) {
  return (
    <section
      aria-label="Що готуємо сьогодні"
      className="flex flex-col gap-3 rounded-xl border border-primary/40 bg-primary/5 p-4"
    >
      <h2 className="font-display text-lg font-medium">Сьогодні</h2>

      <ul className="flex flex-col divide-y divide-primary/15">
        {MEAL_TYPES.map((mealType) => {
          const slot = slots.find((candidate) => candidate.mealType === mealType);
          const isLeftover = slot?.coveredBySlotId != null;
          const sourceDate =
            slot?.coveredBySlotId == null
              ? null
              : sourceDateById.get(slot.coveredBySlotId) ?? null;

          return (
            <li key={mealType} className="flex items-baseline justify-between gap-3 py-2">
              <span className="min-w-20 text-sm text-muted-foreground">
                {MEAL_TYPE_LABELS[mealType]}
              </span>

              {slot?.dish == null ? (
                <span className="flex-1 text-sm text-muted-foreground">не заплановано</span>
              ) : (
                <span className="flex flex-1 flex-col">
                  <Link href={`/dishes/${slot.dish.id}`} className="font-medium hover:underline">
                    {slot.dish.name}
                  </Link>
                  <span className="text-xs text-muted-foreground">
                    {isLeftover ? (
                      <span className="font-medium text-leftover-foreground">
                        залишки
                        {sourceDate === null
                          ? ''
                          : ` від ${Number(sourceDate.slice(8, 10))}-го`}{' '}
                        · тільки розігріти
                      </span>
                    ) : (
                      formatCookTime(slot.dish.cookTimeMin)
                    )}
                  </span>
                </span>
              )}

              {slot?.dish != null && (
                <KcalFigure
                  kcal={computeDishKcal(slot.dish)}
                  className="shrink-0 text-sm text-muted-foreground"
                />
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}

export default async function HomePage({
  searchParams,
}: {
  readonly searchParams: SearchParams;
}) {
  const params = await searchParams;
  const currentDate = today();
  const weekStart = startOfWeek(currentDate);

  const menu = await getCurrentMenu(currentDate);
  const dishes = await listDishes();
  // Whose calories these are: the day total is a household figure, and the grid
  // splits it back per person against each of their own targets.
  const people = (await listUsers()).map(personBandOf);

  const todaySlots = menu?.slots.filter((slot) => slot.date === currentDate) ?? [];
  const sourceDateById = new Map(menu?.slots.map((slot) => [slot.id, slot.date]) ?? []);

  return (
    <main className="mx-auto flex w-full max-w-3xl flex-col gap-5 px-4 py-6 pb-24 sm:pb-6">
      <header className="flex flex-wrap items-baseline justify-between gap-3">
        <div className="flex flex-col">
          <p className="text-sm text-muted-foreground">
            Тиждень з {Number(weekStart.slice(8, 10))}-го
          </p>
          <h1 className="font-display text-2xl font-bold tracking-tight">Меню на тиждень</h1>
        </div>

        {menu === null ? (
          <Button asChild size="sm" disabled={dishes.length === 0}>
            <Link href="/menu/new">Скласти меню</Link>
          </Button>
        ) : (
          <div className="flex gap-2">
            <Button asChild size="sm">
              <Link href={`/menu/${menu.id}/shopping`}>Список покупок</Link>
            </Button>
            <Button asChild size="sm" variant="ghost">
              <Link href="/menu/new">Перескласти</Link>
            </Button>
          </div>
        )}
      </header>

      {params.error !== undefined && (
        <p className="rounded-md bg-destructive/10 p-3 text-sm text-destructive">
          {params.error}
        </p>
      )}

      {menu === null ? (
        <section className="rounded-lg border border-dashed border-border bg-muted/40 p-6 text-center">
          <h2 className="font-display text-lg font-medium">Цей тиждень ще не заплановано</h2>
          {dishes.length === 0 ? (
            <>
              <p className="mt-1 text-sm text-muted-foreground">
                Спочатку потрібні страви — без каталогу генератору нічого вибирати.
              </p>
              <Button asChild className="mt-4">
                <Link href="/dishes/new">Додати першу страву</Link>
              </Button>
            </>
          ) : (
            <>
              <p className="mt-1 text-sm text-muted-foreground">
                {dishes.length} страв у каталозі. Складання займе кілька секунд.
              </p>
              <Button asChild className="mt-4">
                <Link href="/menu/new">Скласти меню на тиждень</Link>
              </Button>
            </>
          )}
        </section>
      ) : (
        <>
          {todaySlots.length > 0 && (
            <TodayCard slots={todaySlots} sourceDateById={sourceDateById} />
          )}

          <WeekGrid
            menuId={menu.id}
            weekStart={menu.weekStart}
            slots={menu.slots}
            today={currentDate}
            kcalByDate={menu.kcalByDate}
            kcalTarget={{
              min: menu.params.dailyKcalMin,
              max: menu.params.dailyKcalMax,
            }}
            people={people}
          />
        </>
      )}
    </main>
  );
}
