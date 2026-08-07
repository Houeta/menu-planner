import { WEEK_LENGTH, addDays, type IsoDate } from '@/domain/dates';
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

/**
 * Ukrainian plural agreement: 1 страва, 2 страви, 5 страв.
 *
 * Shared rather than re-derived per noun — "41 позицій" shipped precisely because
 * the rule was inlined once and the second caller only ever appended `-ів`.
 */
export function plural(count: number, one: string, few: string, many: string): string {
  const lastTwo = Math.abs(count) % 100;
  const last = Math.abs(count) % 10;
  if (lastTwo >= 11 && lastTwo <= 14) return many;
  if (last === 1) return one;
  if (last >= 2 && last <= 4) return few;
  return many;
}

export function pluralizeDishes(count: number): string {
  return `${count} ${plural(count, 'страва', 'страви', 'страв')}`;
}

/** Shopping-list lines: 1 позиція, 2 позиції, 41 позиція, 5 позицій. */
export function pluralizePositions(count: number): string {
  return `${count} ${plural(count, 'позиція', 'позиції', 'позицій')}`;
}

export function pluralizeIngredients(count: number): string {
  return `${count} ${plural(count, 'інгредієнт', 'інгредієнти', 'інгредієнтів')}`;
}

export function pluralizeServings(count: number): string {
  return `${count} ${plural(count, 'порція', 'порції', 'порцій')}`;
}

// --- Dates -----------------------------------------------------------------

/**
 * Dates are formatted through `Intl` with an explicit UTC zone.
 *
 * `IsoDate` is a calendar date with no time and no zone; `new Date('2026-08-03')`
 * is parsed as UTC midnight, so formatting it in the host's zone would render the
 * 2nd anywhere west of Greenwich.
 */
function utcInstant(date: IsoDate): Date {
  return new Date(`${date}T00:00:00Z`);
}

function formatWith(date: IsoDate, options: Intl.DateTimeFormatOptions): string {
  return new Intl.DateTimeFormat('uk-UA', { timeZone: 'UTC', ...options }).format(
    utcInstant(date),
  );
}

/** "3 серпня" — `uk-UA` puts the month in the genitive after a day number. */
export function formatDayMonth(date: IsoDate): string {
  return formatWith(date, { day: 'numeric', month: 'long' });
}

/** "3 серпня 2026" — only where the year is genuinely in question. */
export function formatDayMonthYear(date: IsoDate): string {
  return formatWith(date, { day: 'numeric', month: 'long', year: 'numeric' });
}

/** "понеділок, 3 серпня". */
export function formatLongDate(date: IsoDate): string {
  return formatWith(date, { weekday: 'long', day: 'numeric', month: 'long' });
}

/** "пн, 3 серп." — compact but still unambiguous, for dense grids. */
export function formatShortDate(date: IsoDate): string {
  return formatWith(date, { weekday: 'short', day: 'numeric', month: 'short' });
}

function yearOf(date: IsoDate): string {
  return date.slice(0, 4);
}

function monthOf(date: IsoDate): string {
  return date.slice(5, 7);
}

/**
 * The seven days of a week as one readable span: "3–9 серпня".
 *
 * Replaces "Тиждень з 3-го", which asked the reader to work out which month — and
 * in the last week of December, which year. The month is repeated only when the
 * week actually crosses one, and the year only when it crosses that.
 */
export function formatWeekRange(weekStart: IsoDate): string {
  const weekEnd = addDays(weekStart, WEEK_LENGTH - 1);

  if (yearOf(weekStart) !== yearOf(weekEnd)) {
    return `${formatDayMonthYear(weekStart)} – ${formatDayMonthYear(weekEnd)}`;
  }
  if (monthOf(weekStart) !== monthOf(weekEnd)) {
    return `${formatDayMonth(weekStart)} – ${formatDayMonth(weekEnd)}`;
  }
  return `${Number(weekStart.slice(8, 10))}–${formatDayMonth(weekEnd)}`;
}

/** "Тиждень 3–9 серпня". */
export function formatWeekTitle(weekStart: IsoDate): string {
  return `Тиждень ${formatWeekRange(weekStart)}`;
}

export function formatCookTime(minutes: number): string {
  if (minutes < 60) return `${minutes} хв`;
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return rest === 0 ? `${hours} год` : `${hours} год ${rest} хв`;
}
