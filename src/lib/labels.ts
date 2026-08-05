import type { BaseUnit, Category, MealType, Unit } from '@/domain/types';

/**
 * Ukrainian presentation strings.
 *
 * The domain deliberately carries no display text — it is language-free so it
 * stays portable (SPEC §2). Every user-visible label lives here, which also means
 * there is exactly one place to fix a wording choice.
 */

export const UNIT_LABELS: Readonly<Record<Unit, string>> = {
  g: 'г',
  kg: 'кг',
  ml: 'мл',
  l: 'л',
  tsp: 'ч. л.',
  tbsp: 'ст. л.',
  cup: 'скл.',
  pinch: 'щіпка',
  pcs: 'шт',
};

export const BASE_UNIT_LABELS: Readonly<Record<BaseUnit, string>> = {
  g: 'г',
  ml: 'мл',
  pcs: 'шт',
};

export const MEAL_TYPE_LABELS: Readonly<Record<MealType, string>> = {
  breakfast: 'Сніданок',
  lunch: 'Обід',
  dinner: 'Вечеря',
};

/** Category names in store-walk order, matching `CATEGORIES`. */
export const CATEGORY_LABELS: Readonly<Record<Category, string>> = {
  vegetables: 'Овочі',
  fruits: 'Фрукти',
  meat: 'Мʼясо',
  fish: 'Риба',
  dairy: 'Молочне',
  eggs: 'Яйця',
  bread: 'Хліб',
  grains: 'Крупи й макарони',
  canned: 'Консерви',
  frozen: 'Заморожене',
  spices: 'Спеції',
  oils: 'Олії та соуси',
  sweets: 'Солодке й горіхи',
  drinks: 'Напої',
  household: 'Побутове',
  other: 'Інше',
};

export const WEEKDAY_SHORT_LABELS = ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Нд'] as const;

/**
 * Formats an energy figure.
 *
 * `null` renders as "невідомо", never as `0` — SPEC §3 requires unknown calories
 * to stay visibly unknown, because a zero silently corrupts every day total that
 * includes the dish.
 */
export function formatKcal(value: number | null): string {
  if (value === null) return 'невідомо';
  return `${Math.round(value)} ккал`;
}

/** Trims float dust from computed amounts: 132.50000000000003 → "132.5". */
export function formatAmount(value: number): string {
  const rounded = Math.round(value * 100) / 100;
  return String(rounded);
}

export function formatAmountWithUnit(amount: number, unit: Unit | BaseUnit): string {
  const label = unit in UNIT_LABELS ? UNIT_LABELS[unit as Unit] : String(unit);
  return `${formatAmount(amount)} ${label}`;
}

/** Ukrainian plural: 1 страва, 2 страви, 5 страв. */
export function pluralizeDishes(count: number): string {
  const lastTwo = count % 100;
  const last = count % 10;
  if (lastTwo >= 11 && lastTwo <= 14) return `${count} страв`;
  if (last === 1) return `${count} страва`;
  if (last >= 2 && last <= 4) return `${count} страви`;
  return `${count} страв`;
}

export function formatCookTime(minutes: number): string {
  if (minutes < 60) return `${minutes} хв`;
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return rest === 0 ? `${hours} год` : `${hours} год ${rest} хв`;
}
