import Link from 'next/link';

import { SaveMenuButton } from '@/components/save-menu-form';
import { TodayPanel } from '@/components/today-panel';
import { Button } from '@/components/ui/button';
import { WeekGrid } from '@/components/week-grid';
import { WeekMatrix } from '@/components/week-matrix';
import { startOfWeek } from '@/domain/dates';
import { computeDishKcal } from '@/domain/kcal';
import { personBandOf } from '@/domain/kcal-targets';
import { today } from '@/lib/clock';
import {
  formatWeekRange,
  formatWeekTitle,
  pluralizeDishes,
  pluralizeIngredients,
} from '@/lib/labels';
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

  const band = {
    min: menu?.params.dailyKcalMin ?? 0,
    max: menu?.params.dailyKcalMax ?? 0,
  };
  const todayTotal = menu?.kcalByDate.get(currentDate) ?? 0;
  const todayLeftoverKcal = todaySlots.reduce((sum, slot) => {
    if (slot.dish == null || slot.coveredBySlotId === null) return sum;
    return sum + (computeDishKcal(slot.dish).perServing ?? 0);
  }, 0);
  const isTodayComplete = todaySlots.every(
    (slot) => slot.dish == null || computeDishKcal(slot.dish).isComplete,
  );

  // Distinct things to buy this week. Covered slots cook nothing, so they buy
  // nothing — counting them would inflate the figure the legend states.
  const weekIngredientIds = new Set<number>();
  for (const slot of menu?.slots ?? []) {
    if (slot.dish == null || slot.coveredBySlotId !== null) continue;
    for (const line of slot.dish.ingredients) {
      if (!line.isOptional && !line.ingredient.isPantryStaple) {
        weekIngredientIds.add(line.ingredientId);
      }
    }
  }
  const leftoverSlots = (menu?.slots ?? []).filter(
    (slot) => slot.coveredBySlotId !== null,
  ).length;

  return (
    <main className="mx-auto flex w-full max-w-[1100px] flex-col gap-5 px-4 py-6 pb-24 sm:px-6 sm:pb-8 lg:px-10">
      <header className="flex flex-wrap items-baseline justify-between gap-3">
        <div className="flex flex-col">
          {/* The span, not "з 3-го": a day number alone made the reader work out the
              month, and told them nothing about where the week ends. */}
          <p className="text-sm text-muted-foreground">{formatWeekRange(weekStart)}</p>
          <h1 className="font-display text-2xl font-bold tracking-tight">Меню на тиждень</h1>
        </div>

        {menu === null ? (
          <Button asChild size="sm" disabled={dishes.length === 0}>
            <Link href="/menu/new">Скласти меню</Link>
          </Button>
        ) : (
          <div className="flex flex-wrap gap-2">
            <Button asChild size="sm">
              <Link href={`/menu/${menu.id}/shopping`}>Список покупок</Link>
            </Button>
            {/* Saving belongs next to "Перескласти": regenerating is what destroys a
                week you liked, so the way to keep it has to be in the same reach. */}
            <SaveMenuButton menuId={menu.id} defaultName={formatWeekTitle(menu.weekStart)} />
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
                {pluralizeDishes(dishes.length)} у каталозі. Складання займе кілька секунд.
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
            <TodayPanel
              date={currentDate}
              slots={todaySlots}
              sourceDateById={sourceDateById}
              status={menu.status}
              band={band}
              total={todayTotal}
              leftoverKcal={todayLeftoverKcal}
              isComplete={isTodayComplete}
            />
          )}

          {/*
            Two readings of the same week, each where it can be read. The matrix needs
            seven columns, which do not exist on a phone; the day cards carry the slot
            actions, which is what a phone is for.
          */}
          <div className="hidden lg:block">
            <WeekMatrix weekStart={menu.weekStart} slots={menu.slots} today={currentDate} />
          </div>

          <div className="lg:hidden">
            <WeekGrid
              menuId={menu.id}
              weekStart={menu.weekStart}
              slots={menu.slots}
              today={currentDate}
              kcalByDate={menu.kcalByDate}
              kcalTarget={band}
              people={people}
            />
          </div>

          {/* Stated once, under whichever reading is on screen. */}
          {(leftoverSlots > 0 || weekIngredientIds.size > 0) && (
            <p className="flex flex-wrap items-center gap-x-5 gap-y-1 text-xs text-muted-foreground">
              {leftoverSlots > 0 && (
                <span className="flex items-center gap-2">
                  <span
                    aria-hidden="true"
                    className="size-2.5 rounded-[3px] bg-leftover-surface ring-1 ring-leftover/60"
                  />
                  залишки — тільки розігріти
                </span>
              )}
              {weekIngredientIds.size > 0 && (
                <span>{pluralizeIngredients(weekIngredientIds.size)} на тиждень</span>
              )}
            </p>
          )}
        </>
      )}
    </main>
  );
}
