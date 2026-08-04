import type { Metadata } from 'next';

import { Button } from '@/components/ui/button';
import { CATEGORIES, type Category, type IngredientWithDetails } from '@/domain/types';
import {
  BASE_UNIT_LABELS,
  CATEGORY_LABELS,
  formatAmountWithUnit,
  formatKcal,
} from '@/lib/labels';
import { listIngredients } from '@/services/ingredients';
import { deleteIngredientFormAction, mergeIngredientsFormAction } from './actions';

export const metadata: Metadata = { title: 'Інгредієнти' };

type SearchParams = Promise<{
  readonly error?: string;
  readonly merged?: string;
  readonly deleted?: string;
}>;

function groupByCategory(
  items: readonly IngredientWithDetails[],
): readonly (readonly [Category, readonly IngredientWithDetails[]])[] {
  return CATEGORIES.flatMap((category) => {
    const inCategory = items.filter((item) => item.category === category);
    return inCategory.length === 0 ? [] : [[category, inCategory] as const];
  });
}

export default async function IngredientsPage({
  searchParams,
}: {
  readonly searchParams: SearchParams;
}) {
  const params = await searchParams;
  const ingredients = await listIngredients();
  const grouped = groupByCategory(ingredients);

  return (
    <main className="mx-auto flex w-full max-w-3xl flex-col gap-6 px-4 py-6 pb-24 sm:pb-6">
      <header className="flex flex-col gap-1">
        <h1 className="font-display text-2xl font-bold tracking-tight">Інгредієнти</h1>
        <p className="text-sm text-muted-foreground">
          {ingredients.length} записів. Дублікати не видаляють, а обʼєднують — тоді
          рецепти не ламаються.
        </p>
      </header>

      {params.error !== undefined && (
        <p className="rounded-md bg-destructive/10 p-3 text-sm text-destructive">
          {params.error}
        </p>
      )}
      {params.merged !== undefined && (
        <p className="rounded-md bg-primary/10 p-3 text-sm">
          Обʼєднано в «{params.merged}».
        </p>
      )}
      {params.deleted !== undefined && (
        <p className="rounded-md bg-primary/10 p-3 text-sm">Інгредієнт видалено.</p>
      )}

      {ingredients.length === 0 ? (
        <section className="rounded-lg border border-dashed border-border bg-muted/40 p-6 text-center">
          <h2 className="font-display text-lg font-medium">Довідник порожній</h2>
          <p className="mt-1 text-sm text-muted-foreground">
            Інгредієнти зʼявляться, коли ви додасте першу страву. Або завантажте
            стартовий набір командою <code>npm run db:seed</code>.
          </p>
        </section>
      ) : (
        <>
          <section className="flex flex-col gap-3 rounded-lg border border-border p-4">
            <h2 className="font-display text-base font-medium">Обʼєднати дублікати</h2>
            <p className="text-sm text-muted-foreground">
              Усі згадки першого інгредієнта перейдуть на другий, а його назва
              залишиться як аліас.
            </p>

            <form action={mergeIngredientsFormAction} className="flex flex-col gap-3">
              <div className="flex flex-col gap-3 sm:flex-row">
                <label className="flex flex-1 flex-col gap-1 text-sm">
                  Прибрати
                  <select
                    name="fromId"
                    required
                    className="h-11 rounded-md border border-input bg-transparent px-2"
                  >
                    <option value="">—</option>
                    {ingredients.map((item) => (
                      <option key={item.id} value={item.id}>
                        {item.canonicalName}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="flex flex-1 flex-col gap-1 text-sm">
                  Залишити
                  <select
                    name="intoId"
                    required
                    className="h-11 rounded-md border border-input bg-transparent px-2"
                  >
                    <option value="">—</option>
                    {ingredients.map((item) => (
                      <option key={item.id} value={item.id}>
                        {item.canonicalName}
                      </option>
                    ))}
                  </select>
                </label>
              </div>

              <Button type="submit" variant="secondary" className="self-start">
                Обʼєднати
              </Button>
            </form>
          </section>

          {grouped.map(([category, items]) => (
            <section key={category} className="flex flex-col gap-2">
              <h2 className="font-display text-base font-medium text-muted-foreground">
                {CATEGORY_LABELS[category]}
              </h2>

              <ul className="flex flex-col divide-y divide-border rounded-lg border border-border">
                {items.map((item) => (
                  <li key={item.id} className="flex flex-col gap-1 px-4 py-3">
                    <div className="flex flex-wrap items-baseline justify-between gap-2">
                      <span className="font-medium">{item.canonicalName}</span>
                      <span className="text-sm text-muted-foreground">
                        {item.kcalPer100 === null
                          ? 'ккал невідомо'
                          : `${formatKcal(item.kcalPer100)} / 100 ${BASE_UNIT_LABELS[item.baseUnit]}`}
                      </span>
                    </div>

                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
                      <span>облік у {BASE_UNIT_LABELS[item.baseUnit]}</span>
                      {item.avgWeightG !== null && <span>1 шт ≈ {item.avgWeightG} г</span>}
                      {item.isPantryStaple && <span>є вдома</span>}
                      {item.shelfLifeDays !== null && (
                        <span>псується за {item.shelfLifeDays} дн.</span>
                      )}
                      {item.packSizes.length > 0 && (
                        <span>
                          фасування:{' '}
                          {item.packSizes
                            .map((pack) => pack.label)
                            .join(', ')}
                        </span>
                      )}
                    </div>

                    {item.aliases.length > 0 && (
                      <p className="text-xs text-muted-foreground">
                        також: {item.aliases.join(', ')}
                      </p>
                    )}

                    <form action={deleteIngredientFormAction} className="mt-1">
                      <input type="hidden" name="id" value={item.id} />
                      <button
                        type="submit"
                        className="text-xs text-muted-foreground underline underline-offset-2 hover:text-destructive"
                      >
                        Видалити
                      </button>
                    </form>
                  </li>
                ))}
              </ul>
            </section>
          ))}

          <p className="text-xs text-muted-foreground">
            Пакування показано так, як воно продається:{' '}
            {formatAmountWithUnit(900, 'ml')} молока — це одна пачка.
          </p>
        </>
      )}
    </main>
  );
}
