import type { Metadata } from 'next';
import { notFound } from 'next/navigation';

import { BackLink } from '@/components/back-link';
import { DishForm, type DishFormInitial } from '@/components/dish-form';
import type { DishWithIngredients } from '@/domain/types';
import { getDishById } from '@/services/dishes';

/**
 * Editing an existing dish.
 *
 * The whole dish is loaded on the server and handed to the same form that creates
 * one. Ingredient lines arrive already resolved to catalogue rows, so the picker
 * opens on the chosen ingredient instead of re-searching its name — a re-search
 * could land on a different row after a merge and silently rewrite the recipe.
 */

type PageParams = Promise<{ readonly id: string }>;

export async function generateMetadata({
  params,
}: {
  readonly params: PageParams;
}): Promise<Metadata> {
  const { id } = await params;
  const detail = await getDishById(Number(id));
  return { title: detail === null ? 'Страва' : `Редагувати: ${detail.dish.name}` };
}

function toFormInitial(dish: DishWithIngredients): DishFormInitial {
  return {
    id: dish.id,
    name: dish.name,
    mealTypes: dish.mealTypes,
    baseServings: dish.baseServings,
    cookTimeMin: dish.cookTimeMin,
    prepAheadHours: dish.prepAheadHours,
    batchFriendly: dish.batchFriendly,
    recipeUrl: dish.recipeUrl,
    imageUrl: dish.imageUrl,
    notes: dish.notes,
    kcalOverride: dish.kcalOverride,
    ingredients: dish.ingredients.map((line) => ({
      picked: {
        id: line.ingredient.id,
        canonicalName: line.ingredient.canonicalName,
        baseUnit: line.ingredient.baseUnit,
        kcalPer100: line.ingredient.kcalPer100,
        densityGPerMl: line.ingredient.densityGPerMl,
        avgWeightG: line.ingredient.avgWeightG,
        category: line.ingredient.category,
        // Nothing was searched for, so the "how it matched" fields describe itself.
        matchedText: line.ingredient.canonicalName,
        matchedOn: 'canonical',
      },
      amount: line.amount,
      unit: line.unit,
      isOptional: line.isOptional,
      note: line.note,
    })),
  };
}

export default async function EditDishPage({ params }: { readonly params: PageParams }) {
  const { id } = await params;
  const dishId = Number(id);
  if (!Number.isInteger(dishId)) notFound();

  const detail = await getDishById(dishId);
  if (detail === null) notFound();

  return (
    <main className="mx-auto flex w-full max-w-3xl flex-col gap-5 px-4 py-6 pb-24 sm:pb-6">
      <header className="flex flex-col gap-2">
        <BackLink href={`/dishes/${dishId}`}>{detail.dish.name}</BackLink>
        <h1 className="font-display text-2xl font-bold tracking-tight">Редагувати страву</h1>
      </header>

      <DishForm dish={toFormInitial(detail.dish)} />
    </main>
  );
}
