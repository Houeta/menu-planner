import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';

import { BackLink } from '@/components/back-link';
import { DishImage } from '@/components/dish-image';
import { KcalFigure } from '@/components/kcal-figure';
import { Button } from '@/components/ui/button';
import { MAX_RATING, MIN_RATING } from '@/domain/types';
import { getCurrentUser } from '@/lib/auth';
import {
  MEAL_TYPE_LABELS,
  formatAmountWithUnit,
  formatCookTime,
  formatKcal,
} from '@/lib/labels';
import { getDishById } from '@/services/dishes';
import { listUsers } from '@/services/users';
import { deleteDishFormAction, rateDishFormAction, setDishArchivedFormAction } from '../actions';

type PageParams = Promise<{ readonly id: string }>;

/** Outcomes reported by the form actions, which redirect back here. */
type SearchParams = Promise<{
  readonly archived?: string;
  readonly restored?: string;
  readonly error?: string;
}>;

export async function generateMetadata({
  params,
}: {
  readonly params: PageParams;
}): Promise<Metadata> {
  const { id } = await params;
  const detail = await getDishById(Number(id));
  return { title: detail?.dish.name ?? 'Страва' };
}

const RATING_SCORES = Array.from(
  { length: MAX_RATING - MIN_RATING + 1 },
  (_, index) => MIN_RATING + index,
);

export default async function DishPage({
  params,
  searchParams,
}: {
  readonly params: PageParams;
  readonly searchParams: SearchParams;
}) {
  const { id } = await params;
  const dishId = Number(id);
  if (!Number.isInteger(dishId)) notFound();

  const detail = await getDishById(dishId);
  if (detail === null) notFound();

  const { dish, kcal, ratings } = detail;
  const outcome = await searchParams;
  /**
   * Who is reading this page — with no "first user" fallback.
   *
   * Rating buttons attributed to whoever happens to be first in the table is the
   * exact bug `lib/auth` exists to prevent, so a signed-out visitor reads the scores
   * and cannot cast one.
   */
  const [currentUser, users] = await Promise.all([getCurrentUser(), listUsers()]);
  const scoreByUser = new Map(ratings.map((rating) => [rating.userId, rating.score]));

  return (
    <main className="mx-auto flex w-full max-w-3xl flex-col gap-6 px-4 py-6 pb-24 sm:pb-6">
      <header className="flex flex-col gap-2">
        <BackLink href="/dishes">Страви</BackLink>
        {/* Full width above the title: this is the page where someone decides
            whether they want to cook it. */}
        <DishImage src={dish.imageUrl} alt={dish.name} size="lg" className="mb-1" />
        <h1 className="font-display text-2xl font-bold tracking-tight">{dish.name}</h1>

        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-muted-foreground">
          <span>{dish.mealTypes.map((meal) => MEAL_TYPE_LABELS[meal]).join(' · ')}</span>
          <span aria-hidden="true">•</span>
          <span>{formatCookTime(dish.cookTimeMin)}</span>
          <span aria-hidden="true">•</span>
          <span>{dish.baseServings} порц.</span>
          <span aria-hidden="true">•</span>
          <KcalFigure kcal={kcal} showSource className="text-foreground" />
          <span>на порцію</span>
        </div>

        {dish.prepAheadHours !== null && (
          <p className="rounded-md bg-accent/25 px-3 py-2 text-sm">
            Підготувати за {dish.prepAheadHours} год до готування.
          </p>
        )}

        {dish.batchFriendly && (
          <p className="rounded-md bg-leftover-surface px-3 py-2 text-sm text-leftover-foreground">
            Смачно й наступного дня — може покривати два прийоми їжі.
          </p>
        )}
      </header>

      {outcome.error !== undefined && (
        <p className="rounded-md bg-destructive/10 p-3 text-sm text-destructive">
          {outcome.error}
        </p>
      )}
      {outcome.restored !== undefined && (
        <p className="rounded-md bg-primary/10 p-3 text-sm">
          Страву повернуто з архіву — генератор знову може її пропонувати.
        </p>
      )}

      {/* SPEC §5: an archived dish is out of the generator's pool but stays readable
          in the weeks that already used it. Saying that beats a silent grey badge. */}
      {dish.isArchived && (
        <p className="rounded-md border border-dashed border-border bg-muted/40 p-3 text-sm">
          <span className="font-medium">Страва в архіві.</span> Генератор її не
          пропонує, але у складених раніше тижнях вона залишається.
        </p>
      )}

      <section className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <Button asChild variant="secondary" size="sm">
            <Link href={`/dishes/${dish.id}/edit`}>Редагувати</Link>
          </Button>

          {/* Plain forms: archiving and deleting need no client JavaScript. */}
          <form action={setDishArchivedFormAction}>
            <input type="hidden" name="id" value={dish.id} />
            <input type="hidden" name="isArchived" value={dish.isArchived ? '0' : '1'} />
            <Button type="submit" variant="outline" size="sm">
              {dish.isArchived ? 'Повернути з архіву' : 'Архівувати'}
            </Button>
          </form>
        </div>

        {/* Two steps, on purpose. There is no dialog component here and there need
            not be: the destructive button does not exist until the consequences
            have been unfolded and read. */}
        <details className="rounded-lg border border-destructive/40 p-3">
          <summary className="cursor-pointer text-sm font-medium text-destructive">
            Видалити назавжди
          </summary>
          <div className="mt-3 flex flex-col gap-3">
            <p className="text-sm text-muted-foreground">
              Страва зникне з каталогу разом з оцінками, а дні в меню, де вона стояла,
              стануть порожніми. Скасувати це неможливо. Якщо потрібно лише прибрати
              її з генератора — архівуйте.
            </p>
            <form action={deleteDishFormAction}>
              <input type="hidden" name="id" value={dish.id} />
              <Button type="submit" variant="destructive" size="sm">
                Так, видалити «{dish.name}»
              </Button>
            </form>
          </div>
        </details>
      </section>

      {!kcal.isComplete && kcal.unknown.length > 0 && (
        <p className="rounded-md border border-dashed border-border p-3 text-sm text-muted-foreground">
          Калорійність неповна: немає даних для{' '}
          {kcal.unknown.map((entry) => entry.canonicalName).join(', ')}. Показане
          число — це мінімум.
        </p>
      )}

      <section className="flex flex-col gap-3">
        <h2 className="font-display text-lg font-medium">Інгредієнти</h2>
        <ul className="flex flex-col divide-y divide-border rounded-lg border border-border">
          {dish.ingredients.map((line) => (
            <li
              key={line.ingredientId}
              className="flex items-baseline justify-between gap-3 px-4 py-3"
            >
              <span className="flex flex-col">
                <Link
                  href="/ingredients"
                  className="hover:underline"
                >
                  {line.ingredient.canonicalName}
                </Link>
                {(line.note !== null || line.isOptional) && (
                  <span className="text-xs text-muted-foreground">
                    {[line.isOptional ? 'за бажанням' : null, line.note]
                      .filter((part) => part !== null)
                      .join(' · ')}
                  </span>
                )}
              </span>

              <span className="shrink-0 text-right text-sm">
                <span className="block">{formatAmountWithUnit(line.amount, line.unit)}</span>
                <span className="block text-xs text-muted-foreground">
                  {line.ingredient.kcalPer100 === null
                    ? 'ккал невідомо'
                    : `${formatKcal(line.ingredient.kcalPer100)} / 100`}
                </span>
              </span>
            </li>
          ))}
        </ul>
      </section>

      {dish.recipeUrl !== null && (
        <p>
          <a
            href={dish.recipeUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="text-sm font-medium text-primary underline underline-offset-2"
          >
            Рецепт →
          </a>
        </p>
      )}

      {dish.notes !== null && (
        <section className="flex flex-col gap-2">
          <h2 className="font-display text-lg font-medium">Примітки</h2>
          <p className="whitespace-pre-line text-sm">{dish.notes}</p>
        </section>
      )}

      <section className="flex flex-col gap-3">
        <h2 className="font-display text-lg font-medium">Оцінки</h2>

        {users.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            Ще немає користувачів — оцінювати нікому.
          </p>
        ) : (
          <>
            {currentUser === null && (
              <p className="text-sm text-muted-foreground">
                Щоб оцінити страву, увійдіть — оцінка записується на конкретну людину.
              </p>
            )}

            <ul className="flex flex-col gap-3">
              {users.map((user) => {
                const score = scoreByUser.get(user.id) ?? null;
                const isCurrent = currentUser?.id === user.id;

                return (
                  <li key={user.id} className="flex flex-wrap items-center gap-3">
                    <span className="min-w-28 text-sm font-medium">{user.name}</span>

                    {isCurrent ? (
                      /* A plain form with one submit button per score: no client
                         JavaScript needed for the single most common interaction. */
                      <form action={rateDishFormAction} className="flex items-center gap-1">
                        <input type="hidden" name="dishId" value={dish.id} />
                        {RATING_SCORES.map((candidate) => (
                          <button
                            key={candidate}
                            type="submit"
                            name="score"
                            value={candidate}
                            aria-label={`Оцінити на ${candidate}`}
                            aria-pressed={score === candidate}
                            className={
                              score !== null && candidate <= score
                                ? 'size-11 rounded-md bg-primary text-primary-foreground'
                                : 'size-11 rounded-md border border-border text-muted-foreground'
                            }
                          >
                            {candidate}
                          </button>
                        ))}
                      </form>
                    ) : (
                      <span className="text-sm text-muted-foreground">
                        {score === null ? 'без оцінки' : `★ ${score}`}
                      </span>
                    )}
                  </li>
                );
              })}
            </ul>
          </>
        )}
      </section>
    </main>
  );
}
