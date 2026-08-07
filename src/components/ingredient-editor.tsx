import { X } from 'lucide-react';
import Link from 'next/link';

import {
  addIngredientAliasFormAction,
  removeIngredientAliasFormAction,
  updateIngredientFormAction,
} from '@/app/ingredients/actions';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { CATEGORIES, type IngredientWithDetails } from '@/domain/types';
import { BASE_UNIT_LABELS, CATEGORY_LABELS } from '@/lib/labels';

/**
 * In-place editor for one catalogue row.
 *
 * A plain `<form>`, deliberately: the catalogue is where a wrong calorie figure or
 * a typo gets corrected, and that must not depend on JavaScript any more than merge
 * and delete do. Everything posts to a Server Action which redirects back with the
 * outcome.
 *
 * Three separate forms rather than one, because HTML forbids nesting them and
 * aliases live in their own table with their own uniqueness rule — adding an alias
 * that already belongs to another ingredient has to fail on its own, without
 * discarding an unrelated edit to the calorie field.
 */

const FIELD_CLASS = 'flex flex-col gap-1 text-sm';
const SELECT_CLASS = 'h-11 rounded-md border border-input bg-transparent px-2 text-sm';

export function IngredientEditor({
  ingredient,
  error,
}: {
  readonly ingredient: IngredientWithDetails;
  /** Message from the last refused save on THIS row, shown next to the fields. */
  readonly error?: string;
}) {
  const unitLabel = BASE_UNIT_LABELS[ingredient.baseUnit];

  return (
    <div className="mt-2 flex flex-col gap-4 rounded-lg border border-border bg-muted/40 p-3">
      <form action={updateIngredientFormAction} className="flex flex-col gap-3">
        <input type="hidden" name="id" value={ingredient.id} />

        <div className="grid gap-3 sm:grid-cols-2">
          <label className={FIELD_CLASS}>
            Назва
            <Input
              name="canonicalName"
              defaultValue={ingredient.canonicalName}
              required
              autoComplete="off"
            />
          </label>

          <label className={FIELD_CLASS}>
            Категорія
            <select
              name="category"
              defaultValue={ingredient.category}
              className={SELECT_CLASS}
            >
              {CATEGORIES.map((category) => (
                <option key={category} value={category}>
                  {CATEGORY_LABELS[category]}
                </option>
              ))}
            </select>
          </label>

          <label className={FIELD_CLASS}>
            Ккал на 100 {unitLabel}
            <Input
              name="kcalPer100"
              defaultValue={ingredient.kcalPer100 ?? ''}
              inputMode="decimal"
              placeholder="невідомо"
            />
          </label>

          <label className={FIELD_CLASS}>
            Вага 1 шт, г
            <Input
              name="avgWeightG"
              defaultValue={ingredient.avgWeightG ?? ''}
              inputMode="decimal"
              placeholder="щоб рахувати «2 шт»"
            />
          </label>

          <label className={FIELD_CLASS}>
            Щільність, г/мл
            <Input
              name="densityGPerMl"
              defaultValue={ingredient.densityGPerMl ?? ''}
              inputMode="decimal"
              placeholder="щоб перевести мл у грами"
            />
          </label>

          <label className={FIELD_CLASS}>
            Псується за, днів
            <Input
              name="shelfLifeDays"
              defaultValue={ingredient.shelfLifeDays ?? ''}
              inputMode="numeric"
              placeholder="не псується"
            />
          </label>
        </div>

        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            name="isPantryStaple"
            defaultChecked={ingredient.isPantryStaple}
            className="size-4 accent-primary"
          />
          Завжди є вдома — у списку покупок буде окремо, «перевірити вдома»
        </label>

        <p className="text-xs text-muted-foreground">
          Порожнє поле означає «невідомо» — нуль там ставити не треба, він тихо
          зіпсує розрахунок калорій.
        </p>
        <p className="text-xs text-muted-foreground">
          Облік у {unitLabel}; змінити не можна — усі кількості в рецептах уже
          записані відносно цієї одиниці.
        </p>

        {error !== undefined && (
          <p className="rounded-md bg-destructive/10 p-2 text-sm text-destructive">
            {error}
          </p>
        )}

        <div className="flex flex-wrap gap-2">
          <Button type="submit" size="sm">
            Зберегти
          </Button>
          <Button asChild size="sm" variant="ghost">
            <Link href={`/ingredients#ingredient-${ingredient.id}`}>Скасувати</Link>
          </Button>
        </div>
      </form>

      <div className="flex flex-col gap-2 border-t border-border pt-3">
        <p className="text-sm font-medium">Інші назви</p>
        <p className="text-xs text-muted-foreground">
          За аліасом інгредієнт теж знайдеться — саме так «лук» потрапляє в «цибулю
          ріпчасту» замість того, щоб стати другим записом.
        </p>

        {ingredient.aliases.length > 0 && (
          <form action={removeIngredientAliasFormAction} className="flex flex-wrap gap-2">
            <input type="hidden" name="id" value={ingredient.id} />
            {ingredient.aliases.map((alias) => (
              <button
                key={alias}
                type="submit"
                name="alias"
                value={alias}
                aria-label={`Прибрати аліас «${alias}»`}
                className="pill inline-flex items-center gap-1.5 border border-border bg-card px-3 py-1.5 text-xs hover:border-destructive/50 hover:text-destructive"
              >
                {alias}
                <X aria-hidden="true" size={12} className="shrink-0" />
              </button>
            ))}
          </form>
        )}

        <form action={addIngredientAliasFormAction} className="flex flex-wrap gap-2">
          <input type="hidden" name="id" value={ingredient.id} />
          <Input
            name="alias"
            required
            autoComplete="off"
            placeholder="ще одна назва"
            aria-label="Новий аліас"
            className="w-48"
          />
          <Button type="submit" size="sm" variant="secondary">
            Додати
          </Button>
        </form>
      </div>
    </div>
  );
}
