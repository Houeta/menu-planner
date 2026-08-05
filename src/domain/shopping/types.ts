import type { ConversionWarning } from '../units';
import type {
  BaseUnit,
  Category,
  DishWithIngredients,
  Ingredient,
  PackSize,
  Unit,
} from '../types';

/** One planned meal, as the shopping list needs to see it. */
export type ShoppingSlot = {
  /** Stable identifier for the slot, used only for traceability. */
  readonly key: string;
  /** 'YYYY-MM-DD', shown in the per-dish breakdown. */
  readonly date: string;
  /** Servings COOKED at this slot — already inflated for leftovers. */
  readonly servings: number;
  /**
   * True when this meal is eaten from another slot's leftovers. Such a slot
   * contributes NOTHING: its food was already bought for the source (SPEC §6).
   */
  readonly isCovered: boolean;
  readonly dish: DishWithIngredients | null;
};

export type ShoppingInput = {
  readonly slots: readonly ShoppingSlot[];
  /** Retail packs per ingredient id, used for rounding. */
  readonly packSizesByIngredientId: ReadonlyMap<number, readonly PackSize[]>;
  /** Optional ingredients are excluded by default (SPEC §6). */
  readonly includeOptional?: boolean;
};

/** Which dish needs a line, and how much of it — shown as an expandable detail. */
export type ShoppingUsage = {
  readonly dishId: number;
  readonly dishName: string;
  readonly date: string;
  /** Amount in the unit the recipe was written in, scaled to the servings. */
  readonly amount: number;
  readonly unit: Unit;
};

export type ShoppingPack = {
  readonly count: number;
  readonly label: string;
  readonly sizeInBaseUnit: number;
  readonly totalInBaseUnit: number;
  /** How much is bought but not needed. Useful, and slightly shaming. */
  readonly leftoverInBaseUnit: number;
};

export type ShoppingLine = {
  readonly ingredient: Ingredient;
  readonly amount: number;
  /**
   * Unit the amount is expressed in. Normally the ingredient's base unit; `pcs`
   * when a piece count could not be weighed (SPEC §4).
   */
  readonly unit: BaseUnit;
  /** `null` when no pack size is recorded — then the raw quantity is shown. */
  readonly packs: ShoppingPack | null;
  readonly usedBy: readonly ShoppingUsage[];
  readonly warnings: readonly ConversionWarning[];
};

export type ShoppingGroup = {
  readonly category: Category;
  readonly lines: readonly ShoppingLine[];
};

export type ShoppingList = {
  /** Things to buy: `is_pantry_staple = 0`, grouped in store-walk order. */
  readonly buy: readonly ShoppingGroup[];
  /** Things to check at home: salt, oil, spices, sugar. */
  readonly pantry: readonly ShoppingGroup[];
  readonly lineCount: number;
  /** Conversion problems worth surfacing, e.g. an assumed density. */
  readonly warnings: readonly ConversionWarning[];
};
