import type { Metadata } from 'next';
import Link from 'next/link';

import { DishImage } from '@/components/dish-image';
import { DishSearch } from '@/components/dish-search';
import { KcalFigure } from '@/components/kcal-figure';
import { Button } from '@/components/ui/button';
import { MEAL_TYPES, isMealType, type MealType, type Rating } from '@/domain/types';
import { MEAL_TYPE_LABELS, formatCookTime, pluralizeDishes } from '@/lib/labels';
import { listDishes } from '@/services/dishes';

export const metadata: Metadata = { title: 'Страви' };

/** Average of both people's scores, or `null` when nobody has rated it yet. */
function averageScore(ratings: readonly Rating[]): number | null {
  if (ratings.length === 0) return null;
  const total = ratings.reduce((sum, rating) => sum + rating.score, 0);
  return Math.round((total / ratings.length) * 10) / 10;
}

/**
 * The catalogue's whole state, expressed in the URL.
 *
 * `deleted` and `error` arrive from the form actions in `actions.ts`, which report
 * their outcome by redirecting — see the comment there.
 */
type SearchParams = Promise<{
  readonly q?: string;
  readonly meal?: string;
  readonly archived?: string;
  readonly deleted?: string;
  readonly error?: string;
}>;

type Filters = {
  readonly query: string;
  readonly mealType: MealType | undefined;
  readonly includeArchived: boolean;
};

function filterHref(filters: Filters): string {
  const params = new URLSearchParams();
  if (filters.query.length > 0) params.set('q', filters.query);
  if (filters.mealType !== undefined) params.set('meal', filters.mealType);
  if (filters.includeArchived) params.set('archived', '1');

  return params.size > 0 ? `/dishes?${params.toString()}` : '/dishes';
}

const CHIP_BASE = 'rounded-full px-4 py-2 text-sm';
const CHIP_ON = `${CHIP_BASE} bg-primary font-medium text-primary-foreground`;
const CHIP_OFF = `${CHIP_BASE} border border-border text-muted-foreground`;

export default async function DishesPage({
  searchParams,
}: {
  readonly searchParams: SearchParams;
}) {
  const params = await searchParams;
  const query = params.q?.trim() ?? '';
  const mealType = isMealType(params.meal) ? params.meal : undefined;
  const includeArchived = params.archived === '1';
  const filters: Filters = { query, mealType, includeArchived };

  const dishes = await listDishes({
    ...(query.length > 0 ? { query } : {}),
    ...(mealType === undefined ? {} : { mealType }),
    includeArchived,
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

      {params.deleted !== undefined && (
        <p className="rounded-md bg-primary/10 p-3 text-sm">
          Страву «{params.deleted}» видалено назавжди.
        </p>
      )}
      {params.error !== undefined && (
        <p className="rounded-md bg-destructive/10 p-3 text-sm text-destructive">
          {params.error}
        </p>
      )}

      {/* Still a plain GET form: `DishSearch` searches as you type, and this is what
          makes Enter — and a browser with JavaScript off — reach the same URL. */}
      <form method="get" className="flex flex-col gap-3">
        <DishSearch query={query} mealType={mealType} includeArchived={includeArchived} />

        {/* Without these, submitting the form by hand would silently drop the chips. */}
        {mealType !== undefined && <input type="hidden" name="meal" value={mealType} />}
        {includeArchived && <input type="hidden" name="archived" value="1" />}

        <div className="flex flex-wrap gap-2">
          {MEAL_TYPES.map((candidate) => {
            const isActive = mealType === candidate;
            return (
              <Link
                key={candidate}
                href={filterHref({
                  ...filters,
                  mealType: isActive ? undefined : candidate,
                })}
                aria-pressed={isActive}
                className={isActive ? CHIP_ON : CHIP_OFF}
              >
                {MEAL_TYPE_LABELS[candidate]}
              </Link>
            );
          })}

          {/* Archived dishes are hidden by default because they are out of the
              generator's pool — but they must stay reachable, otherwise archiving a
              dish would be a one-way door with no way back. */}
          <Link
            href={filterHref({ ...filters, includeArchived: !includeArchived })}
            aria-pressed={includeArchived}
            className={includeArchived ? CHIP_ON : CHIP_OFF}
          >
            Показати архів
          </Link>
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
                    className={cardClassName(dish.isArchived)}
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex min-w-0 items-center gap-2">
                        <DishImage src={dish.imageUrl} size="sm" />
                        <h2 className="font-medium">{dish.name}</h2>
                        {dish.isArchived && (
                          <span className="shrink-0 rounded-full border border-border px-2 py-0.5 text-xs text-muted-foreground">
                            в архіві
                          </span>
                        )}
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

/** Archived rows stay legible but visibly out of play. */
function cardClassName(isArchived: boolean): string {
  const base =
    'flex flex-col gap-2 rounded-xl border border-border bg-card p-4 transition-colors hover:border-primary/50';
  return isArchived ? `${base} opacity-70` : base;
}
