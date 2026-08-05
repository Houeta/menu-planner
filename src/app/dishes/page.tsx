import type { Metadata } from 'next';
import Link from 'next/link';

import { DishImage } from '@/components/dish-image';
import { KcalFigure } from '@/components/kcal-figure';
import { Button } from '@/components/ui/button';
import { MEAL_TYPES, isMealType, type Rating } from '@/domain/types';
import { MEAL_TYPE_LABELS, formatCookTime, pluralizeDishes } from '@/lib/labels';
import { listDishes } from '@/services/dishes';

export const metadata: Metadata = { title: 'Страви' };

/** Average of both people's scores, or `null` when nobody has rated it yet. */
function averageScore(ratings: readonly Rating[]): number | null {
  if (ratings.length === 0) return null;
  const total = ratings.reduce((sum, rating) => sum + rating.score, 0);
  return Math.round((total / ratings.length) * 10) / 10;
}

type SearchParams = Promise<{ readonly q?: string; readonly meal?: string }>;

export default async function DishesPage({
  searchParams,
}: {
  readonly searchParams: SearchParams;
}) {
  const params = await searchParams;
  const query = params.q?.trim() ?? '';
  const mealType = isMealType(params.meal) ? params.meal : undefined;

  const dishes = await listDishes({
    ...(query.length > 0 ? { query } : {}),
    ...(mealType === undefined ? {} : { mealType }),
    includeArchived: false,
  });

  const isFiltered = query.length > 0 || mealType !== undefined;

  return (
    <main className="mx-auto flex w-full max-w-3xl flex-col gap-5 px-4 py-6 pb-24 sm:pb-6">
      <header className="flex flex-wrap items-baseline justify-between gap-3">
        <h1 className="font-display text-2xl font-bold tracking-tight">Страви</h1>
        <Button asChild size="sm">
          <Link href="/dishes/new">Додати страву</Link>
        </Button>
      </header>

      {/* A plain GET form: search works with JavaScript disabled and the result
          is a shareable URL. */}
      <form method="get" className="flex flex-col gap-3">
        <div className="flex gap-2">
          <input
            type="search"
            name="q"
            defaultValue={query}
            placeholder="Пошук за назвою"
            aria-label="Пошук страв"
            className="h-11 flex-1 rounded-md border border-input bg-transparent px-3 text-base"
          />
          <Button type="submit" variant="secondary">
            Знайти
          </Button>
        </div>

        <div className="flex flex-wrap gap-2">
          {MEAL_TYPES.map((candidate) => {
            const isActive = mealType === candidate;
            const nextParams = new URLSearchParams();
            if (query.length > 0) nextParams.set('q', query);
            if (!isActive) nextParams.set('meal', candidate);

            return (
              <Link
                key={candidate}
                href={`/dishes${nextParams.size > 0 ? `?${nextParams.toString()}` : ''}`}
                aria-pressed={isActive}
                className={
                  isActive
                    ? 'rounded-full bg-primary px-4 py-2 text-sm font-medium text-primary-foreground'
                    : 'rounded-full border border-border px-4 py-2 text-sm text-muted-foreground'
                }
              >
                {MEAL_TYPE_LABELS[candidate]}
              </Link>
            );
          })}
        </div>
      </form>

      {dishes.length === 0 ? (
        /* SPEC §7: an empty state is an invitation, not a "no data" placeholder. */
        <section className="rounded-lg border border-dashed border-border bg-muted/40 p-6 text-center">
          {isFiltered ? (
            <>
              <h2 className="font-display text-lg font-medium">Нічого не знайшлося</h2>
              <p className="mt-1 text-sm text-muted-foreground">
                Спробуйте іншу назву або приберіть фільтр.
              </p>
              <Button asChild variant="ghost" size="sm" className="mt-3">
                <Link href="/dishes">Показати всі</Link>
              </Button>
            </>
          ) : (
            <>
              <h2 className="font-display text-lg font-medium">Тут поки порожньо</h2>
              <p className="mt-1 text-sm text-muted-foreground">
                Додайте першу страву — і генератор зможе складати меню.
              </p>
              <Button asChild className="mt-4">
                <Link href="/dishes/new">Додати першу страву</Link>
              </Button>
            </>
          )}
        </section>
      ) : (
        <>
          <p className="text-sm text-muted-foreground">{pluralizeDishes(dishes.length)}</p>

          <ul className="flex flex-col gap-2">
            {dishes.map(({ dish, kcal, ratings, ingredientCount }) => {
              const score = averageScore(ratings);

              return (
                <li key={dish.id}>
                  <Link
                    href={`/dishes/${dish.id}`}
                    className="flex flex-col gap-2 rounded-xl border border-border bg-card p-4 transition-colors hover:border-primary/50"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex min-w-0 items-center gap-2">
                        <DishImage src={dish.imageUrl} size="sm" />
                        <h2 className="font-medium">{dish.name}</h2>
                      </div>
                      <span className="shrink-0 text-sm text-muted-foreground">
                        {score === null ? 'без оцінки' : `★ ${score}`}
                      </span>
                    </div>

                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-muted-foreground">
                      <span>{dish.mealTypes.map((m) => MEAL_TYPE_LABELS[m]).join(' · ')}</span>
                      <span aria-hidden="true">•</span>
                      <span className="tabular-nums">{formatCookTime(dish.cookTimeMin)}</span>
                      <span aria-hidden="true">•</span>
                      <KcalFigure kcal={kcal} className="tabular-nums" />
                      <span aria-hidden="true">•</span>
                      <span className="tabular-nums">{ingredientCount} інгр.</span>
                      {dish.batchFriendly && (
                        <span className="rounded-full bg-leftover-surface px-2 py-0.5 text-xs text-leftover-foreground">
                          на два дні
                        </span>
                      )}
                    </div>
                  </Link>
                </li>
              );
            })}
          </ul>
        </>
      )}
    </main>
  );
}
