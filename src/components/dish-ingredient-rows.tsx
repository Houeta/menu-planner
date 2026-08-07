'use client';

import type { PickedIngredient } from '@/app/dishes/actions';
import { IngredientPicker } from '@/components/ingredient-picker';
import { KcalFigure } from '@/components/kcal-figure';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import type { DishKcal } from '@/domain/kcal';
import { UNITS, type Unit } from '@/domain/types';
import { UNIT_LABELS } from '@/lib/labels';

/**
 * The recipe-lines editor of the dish form.
 *
 * Split out of `dish-form.tsx` when that file had to serve editing as well as
 * creation: the rows are half the markup and none of the submit logic, and keeping
 * them together pushed the file past the size where it can be read in one sitting.
 *
 * The rows are NOT stateful here. The calorie readout is derived from them by the
 * form, so a second copy of the list would be a second source of truth and the
 * preview would drift from what actually gets saved.
 */

export type IngredientRow = {
  readonly key: number;
  readonly picked: PickedIngredient | null;
  readonly rawName: string;
  readonly amount: string;
  readonly unit: Unit;
  readonly isOptional: boolean;
  readonly note: string;
};

export function emptyRow(key: number): IngredientRow {
  return {
    key,
    picked: null,
    rawName: '',
    amount: '',
    unit: 'g',
    isOptional: false,
    note: '',
  };
}

/** `null` for anything that is not a usable positive amount, including empty. */
export function parseAmount(raw: string): number | null {
  const value = Number(raw.trim().replace(',', '.'));
  return Number.isFinite(value) && value > 0 ? value : null;
}

export function DishIngredientRows({
  rows,
  kcal,
  onUpdateRow,
  onAddRow,
  onRemoveRow,
}: {
  readonly rows: readonly IngredientRow[];
  readonly kcal: DishKcal;
  readonly onUpdateRow: (key: number, patch: Partial<IngredientRow>) => void;
  readonly onAddRow: () => void;
  readonly onRemoveRow: (key: number) => void;
}) {
  return (
    <section className="flex flex-col gap-3">
      <div className="flex items-baseline justify-between">
        <h2 className="text-sm font-medium">Інгредієнти</h2>
        <p className="text-sm text-muted-foreground">
          На порцію: <KcalFigure kcal={kcal} className="font-medium text-foreground" />
        </p>
      </div>

      <ul className="flex flex-col gap-4">
        {rows.map((row) => (
          <li key={row.key} className="rounded-lg border border-border p-3">
            <IngredientPicker
              value={row.picked}
              rawName={row.rawName}
              onPick={(picked) => {
                // Adopt the ingredient's own unit as a sensible default.
                onUpdateRow(row.key, {
                  picked,
                  ...(picked !== null && row.amount === '' ? { unit: picked.baseUnit } : {}),
                });
              }}
              onRawNameChange={(rawName) => onUpdateRow(row.key, { rawName })}
            />

            <div className="mt-3 flex flex-wrap items-end gap-3">
              <div className="flex w-24 flex-col gap-1">
                <Label htmlFor={`amount-${row.key}`} className="text-xs">
                  Кількість
                </Label>
                <Input
                  id={`amount-${row.key}`}
                  value={row.amount}
                  onChange={(event) => onUpdateRow(row.key, { amount: event.target.value })}
                  inputMode="decimal"
                />
              </div>

              <div className="flex w-28 flex-col gap-1">
                <Label htmlFor={`unit-${row.key}`} className="text-xs">
                  Одиниця
                </Label>
                <select
                  id={`unit-${row.key}`}
                  value={row.unit}
                  onChange={(event) =>
                    onUpdateRow(row.key, { unit: event.target.value as Unit })
                  }
                  className="h-9 rounded-md border border-input bg-transparent px-2 text-sm"
                >
                  {UNITS.map((unit) => (
                    <option key={unit} value={unit}>
                      {UNIT_LABELS[unit]}
                    </option>
                  ))}
                </select>
              </div>

              <div className="flex min-w-40 flex-1 flex-col gap-1">
                <Label htmlFor={`note-${row.key}`} className="text-xs">
                  Примітка
                </Label>
                <Input
                  id={`note-${row.key}`}
                  value={row.note}
                  onChange={(event) => onUpdateRow(row.key, { note: event.target.value })}
                  placeholder="напр. дрібно порізати"
                />
              </div>

              <label className="flex items-center gap-2 text-sm text-muted-foreground">
                <input
                  type="checkbox"
                  checked={row.isOptional}
                  onChange={(event) =>
                    onUpdateRow(row.key, { isOptional: event.target.checked })
                  }
                />
                За бажанням
              </label>

              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => onRemoveRow(row.key)}
                disabled={rows.length === 1}
              >
                Прибрати
              </Button>
            </div>
          </li>
        ))}
      </ul>

      <Button
        type="button"
        variant="outline"
        size="sm"
        onClick={onAddRow}
        className="self-start"
      >
        Додати інгредієнт
      </Button>
    </section>
  );
}
