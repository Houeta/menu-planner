import type { IsoDate } from '@/domain/dates';
import { isoWeekday } from '@/domain/dates';
import { computeDishKcal } from '@/domain/kcal';
import type { MealType, MenuSlotWithDish, User } from '@/domain/types';
import {
  MEAL_TYPE_LABELS,
  WEEKDAY_SHORT_LABELS,
  formatAmountWithUnit,
  formatCookTime,
  formatKcal,
} from '@/lib/labels';

/**
 * Every Ukrainian string the bot sends.
 *
 * Kept apart from the handlers because SPEC §9 asks for exactly that: wording gets
 * revised far more often than logic, and nobody should have to read control flow to
 * change a greeting.
 *
 * Formatting is HTML rather than Markdown — dish names contain apostrophes and
 * parentheses that Markdown would need escaped, and a broken escape is a message that
 * fails to send.
 */

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function dayLabel(date: IsoDate): string {
  const weekday = WEEKDAY_SHORT_LABELS[isoWeekday(date) - 1] ?? '';
  return `${weekday} ${Number(date.slice(8, 10))}`;
}

// --- Binding ---------------------------------------------------------------

export const startWithoutCode = [
  '👋 Привіт! Це планувальник меню.',
  '',
  'Щоб привʼязати цей чат, візьміть код у налаштуваннях на сайті',
  'і надішліть <code>/start КОД</code>.',
].join('\n');

export function boundSuccessfully(user: User): string {
  return [
    `✅ Готово, ${escapeHtml(user.name)}.`,
    '',
    'Тепер я надсилатиму нагадування про їжу й меню на затвердження.',
    '',
    'Команди: /today, /menu, /shopping, /rate',
  ].join('\n');
}

export function bindFailed(reason: string): string {
  return `⚠️ ${escapeHtml(reason)}`;
}

export const notBound = [
  '🔒 Цей чат ще не привʼязаний.',
  '',
  'Візьміть код у налаштуваннях і надішліть <code>/start КОД</code>.',
].join('\n');

// --- Menu views ------------------------------------------------------------

function slotLine(slot: MenuSlotWithDish, sourceDate: IsoDate | null): string {
  const label = MEAL_TYPE_LABELS[slot.mealType];

  if (slot.dish === null) {
    return `${label}: —`;
  }

  const kcal = formatKcal(computeDishKcal(slot.dish).perServing);

  if (slot.coveredBySlotId !== null) {
    const from = sourceDate === null ? '' : ` від ${dayLabel(sourceDate)}`;
    return `${label}: ${escapeHtml(slot.dish.name)} — залишки${from}, розігріти · ${kcal}`;
  }

  return `${label}: ${escapeHtml(slot.dish.name)} · ${formatCookTime(slot.dish.cookTimeMin)} · ${kcal}`;
}

export function todayMenu(
  date: IsoDate,
  slots: readonly MenuSlotWithDish[],
  sourceDateById: ReadonlyMap<number, IsoDate>,
): string {
  if (slots.length === 0) {
    return `На ${dayLabel(date)} нічого не заплановано.`;
  }

  return [
    `<b>Сьогодні, ${dayLabel(date)}</b>`,
    '',
    ...slots.map((slot) =>
      slotLine(slot, slot.coveredBySlotId === null ? null : sourceDateById.get(slot.coveredBySlotId) ?? null),
    ),
  ].join('\n');
}

export function weekMenu(
  weekStart: IsoDate,
  slots: readonly MenuSlotWithDish[],
  kcalByDate: ReadonlyMap<IsoDate, number>,
): string {
  if (slots.length === 0) return 'Меню на цей тиждень ще не складено.';

  const dates = [...new Set(slots.map((slot) => slot.date))].sort();

  const body = dates.flatMap((date) => {
    const daySlots = slots.filter((slot) => slot.date === date);
    const total = Math.round(kcalByDate.get(date) ?? 0);

    return [
      '',
      `<b>${dayLabel(date)}</b> — ${total} ккал`,
      ...daySlots.map((slot) => {
        const name = slot.dish === null ? '—' : escapeHtml(slot.dish.name);
        const leftovers = slot.coveredBySlotId === null ? '' : ' (залишки)';
        return `· ${MEAL_TYPE_LABELS[slot.mealType]}: ${name}${leftovers}`;
      }),
    ];
  });

  return [`<b>Тиждень з ${dayLabel(weekStart)}</b>`, ...body].join('\n');
}

export function shoppingLink(url: string, lineCount: number): string {
  return [
    `🛒 <b>Список покупок</b> — ${lineCount} позицій`,
    '',
    `<a href="${url}">Відкрити</a>`,
  ].join('\n');
}

export const noMenuYet = 'Меню на цей тиждень ще немає. Складіть його на сайті.';

// --- Reminders -------------------------------------------------------------

export function mealReminder(
  slot: MenuSlotWithDish,
  sourceDate: IsoDate | null,
): string {
  if (slot.dish === null) {
    return `${MEAL_TYPE_LABELS[slot.mealType]}: нічого не заплановано.`;
  }

  const dish = slot.dish;
  const kcal = formatKcal(computeDishKcal(dish).perServing);
  const header = `<b>${MEAL_TYPE_LABELS[slot.mealType]}</b> — ${escapeHtml(dish.name)}`;

  // SPEC §9: leftovers get different copy. Nothing to cook is the whole point.
  if (slot.coveredBySlotId !== null) {
    const from = sourceDate === null ? '' : ` від ${dayLabel(sourceDate)}`;
    return [
      header,
      '',
      `Це залишки${from} — готувати не треба, тільки розігріти. 🍲`,
      `${kcal} на порцію.`,
    ].join('\n');
  }

  const ingredients = dish.ingredients
    .filter((line) => !line.isOptional)
    .map((line) => `· ${escapeHtml(line.ingredient.canonicalName)} — ${formatAmountWithUnit(line.amount, line.unit)}`);

  const recipe =
    dish.recipeUrl === null ? [] : ['', `<a href="${dish.recipeUrl}">Рецепт</a>`];

  return [
    header,
    `${formatCookTime(dish.cookTimeMin)} · ${kcal} на порцію`,
    '',
    ...ingredients,
    ...recipe,
  ].join('\n');
}

export function prepAheadReminder(
  entries: readonly { readonly mealType: MealType; readonly dishName: string; readonly hours: number }[],
): string {
  const lines = entries.map(
    (entry) =>
      `· ${escapeHtml(entry.dishName)} (${MEAL_TYPE_LABELS[entry.mealType]}) — за ${entry.hours} год`,
  );

  return [
    '⏰ <b>Підготувати на завтра</b>',
    '',
    ...lines,
    '',
    'Замочити або замаринувати варто зараз — інакше зранку не встигнете.',
  ].join('\n');
}

// --- Approval flow ---------------------------------------------------------

export function weeklyPlanProposal(
  weekStart: IsoDate,
  slots: readonly MenuSlotWithDish[],
  kcalByDate: ReadonlyMap<IsoDate, number>,
): string {
  return [
    '📅 <b>Меню на наступний тиждень</b>',
    '',
    weekMenu(weekStart, slots, kcalByDate),
    '',
    'Підходить?',
  ].join('\n');
}

export function approvalRecorded(state: {
  readonly approvedCount: number;
  readonly required: number;
}): string {
  const remaining = Math.max(0, state.required - state.approvedCount);
  if (remaining === 0) return '✅ Обидва підтвердили.';
  return `✅ Прийнято. Чекаємо ще ${remaining}.`;
}

export function menuApproved(url: string): string {
  return [
    '🎉 <b>Меню затверджено.</b>',
    '',
    `Список покупок: <a href="${url}">відкрити</a>`,
  ].join('\n');
}

export const approvalNudge = [
  '⏳ Меню на наступний тиждень усе ще чекає підтвердження.',
  '',
  'Якщо все гаразд — натисніть «Підходить» у повідомленні вище.',
].join('\n');

export function slotPickerPrompt(): string {
  return 'Яку страву замінити?';
}

export function slotReplaced(slot: MenuSlotWithDish): string {
  const name = slot.dish === null ? '—' : escapeHtml(slot.dish.name);
  return `🔄 ${dayLabel(slot.date)}, ${MEAL_TYPE_LABELS[slot.mealType]}: ${name}`;
}

export const menuRegenerated = '🔄 Склав інший варіант.';

// --- Ratings ---------------------------------------------------------------

export const ratePrompt = 'Що оцінюємо?';

export function rateAsk(dishName: string): string {
  return `Як вам «${escapeHtml(dishName)}»?`;
}

export function rateRecorded(dishName: string, score: number): string {
  return `⭐ ${escapeHtml(dishName)} — ${score}/5. Дякую, це впливає на наступні меню.`;
}

export const nothingToRate = 'Поки немає нічого приготованого, що можна оцінити.';

// --- Errors ----------------------------------------------------------------

export const genericError = '⚠️ Щось пішло не так. Спробуйте ще раз.';

export const unknownCommand = [
  'Не знаю такої команди.',
  '',
  'Доступні: /today, /menu, /shopping, /rate',
].join('\n');
