import Link from 'next/link';

import { today } from '@/lib/clock';
import { startOfWeek, weekDates } from '@/domain/dates';
import { MEAL_TYPES } from '@/domain/types';

/**
 * M0 placeholder for the week grid.
 *
 * SPEC §7 makes the grid itself the hero of this page, and SPEC §13 forbids
 * polishing the UI before the flow works on real data. So this renders the real
 * week skeleton — correct dates, correct meal rows, mobile-first — and says
 * plainly that dishes arrive with the generator in M2, rather than faking
 * content.
 */

const WEEKDAY_LABELS = ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Нд'] as const;

const MEAL_LABELS: Readonly<Record<(typeof MEAL_TYPES)[number], string>> = {
  breakfast: 'Сніданок',
  lunch: 'Обід',
  dinner: 'Вечеря',
};

function formatDayLabel(date: string, index: number): string {
  const day = Number(date.slice(8, 10));
  return `${WEEKDAY_LABELS[index] ?? ''} ${day}`;
}

export default function HomePage() {
  const currentWeekStart = startOfWeek(today());
  const dates = weekDates(currentWeekStart);

  return (
    <main className="mx-auto flex w-full max-w-3xl flex-col gap-6 px-4 py-8">
      <header className="flex flex-col gap-1">
        <p className="text-sm font-medium text-muted-foreground">Тиждень</p>
        <h1 className="font-display text-2xl font-bold tracking-tight sm:text-3xl">
          Меню на тиждень
        </h1>
      </header>

      <section
        aria-label="Сітка тижня"
        className="flex flex-col gap-3"
      >
        {dates.map((date, index) => (
          <article
            key={date}
            className="rounded-lg border border-border bg-card p-4"
          >
            <h2 className="font-display text-sm font-medium text-muted-foreground">
              {formatDayLabel(date, index)}
            </h2>
            <ul className="mt-3 flex flex-col gap-2">
              {MEAL_TYPES.map((mealType) => (
                <li
                  key={mealType}
                  className="flex items-baseline justify-between gap-3 border-b border-dashed border-border pb-2 last:border-0 last:pb-0"
                >
                  <span className="text-sm text-muted-foreground">
                    {MEAL_LABELS[mealType]}
                  </span>
                  <span className="text-sm text-muted-foreground/60">—</span>
                </li>
              ))}
            </ul>
          </article>
        ))}
      </section>

      <aside className="rounded-lg border border-dashed border-border bg-muted/40 p-4">
        <h2 className="font-display text-base font-medium">Ще нічого не заплановано</h2>
        <p className="mt-1 text-sm text-muted-foreground">
          Каталог страв і генератор меню з&apos;являться на наступних кроках. Поки що
          готова тільки основа: схема бази даних, конверсія одиниць і розрахунок
          калорійності.
        </p>
        <Link
          href="/dishes"
          className="mt-3 inline-flex items-center rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90"
        >
          Каталог страв
        </Link>
      </aside>
    </main>
  );
}
