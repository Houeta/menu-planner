import type { Metadata } from 'next';
import Link from 'next/link';

import { IngredientCreateForm } from '@/components/ingredient-create-form';
import { IngredientEditor } from '@/components/ingredient-editor';
import { Button } from '@/components/ui/button';
import { CATEGORIES, type Category, type IngredientWithDetails } from '@/domain/types';
import {
  BASE_UNIT_LABELS,
  CATEGORY_LABELS,
  formatAmountWithUnit,
  formatKcal,
  pluralizeIngredients,
} from '@/lib/labels';
import { listIngredients } from '@/services/ingredients';
import { deleteIngredientFormAction, mergeIngredientsFormAction } from './actions';

export const metadata: Metadata = { title: 'Інгредієнти' };

type SearchParams = Promise<{
  readonly error?: string;
  readonly merged?: string;
  readonly deleted?: string;
  /** Id of the row whose editor is open; survives a refused save. */
  readonly edit?: string;
  /** Id of the row that was just written. */
  readonly saved?: string;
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

  // A refused save belongs beside the fields that caused it, not at the top of a
  // page the person has already scrolled past.
  const isRowError = params.edit !== undefined && params.error !== undefined;

  return (
    <main className="mx-auto flex w-full max-w-3xl flex-col gap-6 px-4 py-6 pb-24 sm:pb-6">
      <header className="flex flex-col gap-1">
        <h1 className="font-display text-2xl font-bold tracking-tight">Інгредієнти</h1>
        <p className="text-sm text-muted-foreground">
          {pluralizeIngredients(ingredients.length)}. Назву, калорійність і категорію
          можна виправити тут. Дублікати не видаляють, а обʼєднують — тоді рецепти не
          ламаються.
        </p>
      </header>

      {!isRowError && params.error !== undefined && (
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

      <IngredientCreateForm />

      {ingredients.length === 0 ? (
        <section className="rounded-lg border border-dashed border-border bg-muted/40 p-6 text-center">
          <h2 className="font-display text-lg font-medium">Довідник порожній</h2>
          <p className="mt-1 text-sm text-muted-foreground">
            Додайте продукт вище — або він зʼявиться сам разом із першою стравою.
            Стартовий набір завантажується командою <code>npm run db:seed</code>.
          </p>
        </section>
      ) : (
        <>
          <section className="flex flex-col gap-3 rounded-xl border border-border p-4">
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

              <ul className="flex flex-col divide-y divide-border rounded-xl border border-border">
                {items.map((item) => {
                  const isEditing = params.edit === String(item.id);

                  return (
                    // The anchor every action redirects to — see backWith() in actions.ts.
                    <li
                      key={item.id}
                      id={`ingredient-${item.id}`}
                      className="flex scroll-mt-4 flex-col gap-1 px-4 py-3"
                    >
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
                        {item.avgWeightG !== null && (
                          <span>1 шт ≈ {item.avgWeightG} г</span>
                        )}
                        {item.isPantryStaple && <span>є вдома</span>}
                        {item.shelfLifeDays !== null && (
                          <span>псується за {item.shelfLifeDays} дн.</span>
                        )}
                        {item.packSizes.length > 0 && (
                          <span>
                            фасування:{' '}
                            {item.packSizes.map((pack) => pack.label).join(', ')}
                          </span>
                        )}
                      </div>

                      {item.aliases.length > 0 && (
                        <p className="text-xs text-muted-foreground">
                          також: {item.aliases.join(', ')}
                        </p>
                      )}

                      {params.saved === String(item.id) && (
                        <p className="text-xs text-primary">Збережено.</p>
                      )}

                      <div className="mt-1 flex flex-wrap items-center gap-2">
                        <Button asChild size="sm" variant="outline">
                          <Link
                            href={
                              isEditing
                                ? `/ingredients#ingredient-${item.id}`
                                : `/ingredients?edit=${item.id}#ingredient-${item.id}`
                            }
                          >
                            {isEditing ? 'Згорнути' : 'Змінити'}
                          </Link>
                        </Button>

                        <form action={deleteIngredientFormAction}>
                          <input type="hidden" name="id" value={item.id} />
                          <Button
                            type="submit"
                            size="sm"
                            variant="ghost"
                            className="text-muted-foreground hover:text-destructive"
                          >
                            Видалити
                          </Button>
                        </form>
                      </div>

                      {isEditing && (
                        <IngredientEditor
                          ingredient={item}
                          error={isRowError ? params.error : undefined}
                        />
                      )}
                    </li>
                  );
                })}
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
