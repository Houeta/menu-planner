import { CATEGORIES, categoryOrder, type BaseUnit, type Category, type PackSize } from '../types';
import { roundTo, toBaseUnit, type ConversionWarning } from '../units';
import type {
  ShoppingGroup,
  ShoppingInput,
  ShoppingLine,
  ShoppingList,
  ShoppingPack,
  ShoppingUsage,
} from './types';

export type * from './types';

/**
 * Shopping list aggregation (SPEC §6). A pure function of a menu.
 *
 * The rule that matters most is the smallest: a slot covered by leftovers adds
 * nothing. Its food was already bought as part of the source slot's increased
 * servings, and counting it again is the easiest way to buy everything twice.
 *
 * Aggregation is keyed on `(ingredientId, resolvedUnit)` rather than on the
 * ingredient alone. An ingredient counted in pieces with no `avg_weight_g` stays
 * in pieces all the way here (SPEC §4), so one ingredient can produce two lines —
 * which is honest, where a single line would have to invent a conversion.
 */

type Accumulator = {
  readonly ingredient: ShoppingLine['ingredient'];
  readonly unit: BaseUnit;
  amount: number;
  readonly usedBy: ShoppingUsage[];
  readonly warnings: ConversionWarning[];
};

function accumulatorKey(ingredientId: number, unit: BaseUnit): string {
  return `${ingredientId}|${unit}`;
}

/**
 * Pack used for rounding: the default one, else the smallest available.
 *
 * Smallest rather than largest, because over-buying by a whole large pack is the
 * more expensive mistake.
 */
function choosePack(packs: readonly PackSize[]): PackSize | null {
  if (packs.length === 0) return null;

  const preferred = packs.find((pack) => pack.isDefault);
  if (preferred !== undefined) return preferred;

  return [...packs].sort((a, b) => a.sizeInBaseUnit - b.sizeInBaseUnit)[0] ?? null;
}

function buildPack(
  needed: number,
  packs: readonly PackSize[],
  lineUnit: BaseUnit,
  baseUnit: BaseUnit,
): ShoppingPack | null {
  // Pack sizes are recorded in the ingredient's base unit; if the line ended up
  // in a different unit, rounding to packs would be meaningless.
  if (lineUnit !== baseUnit) return null;

  const pack = choosePack(packs);
  if (pack === null || pack.sizeInBaseUnit <= 0) return null;

  const count = Math.ceil(needed / pack.sizeInBaseUnit);
  const totalInBaseUnit = count * pack.sizeInBaseUnit;

  return {
    count,
    label: pack.label,
    sizeInBaseUnit: pack.sizeInBaseUnit,
    totalInBaseUnit: roundTo(totalInBaseUnit, 2),
    leftoverInBaseUnit: roundTo(totalInBaseUnit - needed, 2),
  };
}

function groupByCategory(lines: readonly ShoppingLine[]): readonly ShoppingGroup[] {
  return CATEGORIES.flatMap((category) => {
    const inCategory = lines
      .filter((line) => line.ingredient.category === category)
      .sort((a, b) =>
        a.ingredient.canonicalName.localeCompare(b.ingredient.canonicalName, 'uk'),
      );

    return inCategory.length === 0
      ? []
      : [{ category: category as Category, lines: inCategory }];
  }).sort((a, b) => categoryOrder(a.category) - categoryOrder(b.category));
}

export function buildShoppingList(input: ShoppingInput): ShoppingList {
  const includeOptional = input.includeOptional ?? false;
  const accumulators = new Map<string, Accumulator>();
  const allWarnings: ConversionWarning[] = [];

  for (const slot of input.slots) {
    // The two conditions that keep the list honest.
    if (slot.isCovered || slot.dish === null) continue;

    const { dish } = slot;
    const baseServings = dish.baseServings > 0 ? dish.baseServings : 1;
    const scale = slot.servings / baseServings;

    for (const line of dish.ingredients) {
      if (!includeOptional && line.isOptional) continue;

      const scaledAmount = line.amount * scale;
      const conversion = toBaseUnit(scaledAmount, line.unit, line.ingredient);
      allWarnings.push(...conversion.warnings);

      const key = accumulatorKey(line.ingredientId, conversion.unit);
      const existing = accumulators.get(key);

      const usage: ShoppingUsage = {
        dishId: dish.id,
        dishName: dish.name,
        date: slot.date,
        amount: roundTo(scaledAmount, 2),
        unit: line.unit,
      };

      if (existing === undefined) {
        accumulators.set(key, {
          ingredient: line.ingredient,
          unit: conversion.unit,
          amount: conversion.amount,
          usedBy: [usage],
          warnings: [...conversion.warnings],
        });
        continue;
      }

      existing.amount += conversion.amount;
      existing.usedBy.push(usage);
      existing.warnings.push(...conversion.warnings);
    }
  }

  const lines: ShoppingLine[] = [...accumulators.values()].map((entry) => ({
    ingredient: entry.ingredient,
    amount: roundTo(entry.amount, 2),
    unit: entry.unit,
    packs: buildPack(
      entry.amount,
      input.packSizesByIngredientId.get(entry.ingredient.id) ?? [],
      entry.unit,
      entry.ingredient.baseUnit,
    ),
    usedBy: entry.usedBy,
    warnings: entry.warnings,
  }));

  // SPEC §6: two sections. Staples are checked at home, not bought blind.
  const buy = lines.filter((line) => !line.ingredient.isPantryStaple);
  const pantry = lines.filter((line) => line.ingredient.isPantryStaple);

  return {
    buy: groupByCategory(buy),
    pantry: groupByCategory(pantry),
    lineCount: lines.length,
    warnings: allWarnings,
  };
}

/**
 * Renders the list as plain text for pasting into a messenger (SPEC §6).
 *
 * Kept in the domain because it is a pure formatting function over the list, and
 * both the web "copy" button and the Telegram bot need exactly this output.
 * Section and category names are supplied by the caller so the domain stays
 * language-free.
 */
export type ShoppingTextLabels = {
  readonly buyHeading: string;
  readonly pantryHeading: string;
  readonly categoryLabel: (category: Category) => string;
  readonly unitLabel: (unit: BaseUnit) => string;
};

export function formatShoppingListAsText(
  list: ShoppingList,
  labels: ShoppingTextLabels,
): string {
  const renderGroups = (groups: readonly ShoppingGroup[]): readonly string[] =>
    groups.flatMap((group) => [
      '',
      `${labels.categoryLabel(group.category)}:`,
      ...group.lines.map((line) => {
        const quantity =
          line.packs === null
            ? `${line.amount} ${labels.unitLabel(line.unit)}`
            : `${line.packs.count} × ${line.packs.label}`;
        return `- ${line.ingredient.canonicalName} — ${quantity}`;
      }),
    ]);

  const sections: string[] = [labels.buyHeading, ...renderGroups(list.buy)];

  if (list.pantry.length > 0) {
    sections.push('', labels.pantryHeading, ...renderGroups(list.pantry));
  }

  return sections.join('\n').trim();
}
