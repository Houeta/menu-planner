import type { IsoDate } from '@/domain/dates';
import { computeDishKcal } from '@/domain/kcal';
import type { ShoppingGroup, ShoppingLine, ShoppingList } from '@/domain/shopping';
import type { MealType, MenuSlotWithDish, User } from '@/domain/types';
import {
  CATEGORY_LABELS,
  MEAL_TYPE_LABELS,
  formatAmountWithUnit,
  formatCookTime,
  formatKcal,
  formatLongDate,
  formatShortDate,
  formatWeekTitle,
  pluralizePositions,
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
 *
 * The long views are built as *blocks* and returned as an array of messages rather
 * than one string. A seven-day menu and a forty-line shopping list both run past
 * Telegram's 4096-character limit, and an over-long message is not truncated by
 * Telegram — it is refused outright, so the week would simply never arrive.
 */

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

/** `Intl` returns "понеділок"; a heading of its own wants "Понеділок". */
function capitalize(value: string): string {
  return value.charAt(0).toUpperCase() + value.slice(1);
}

function truncate(value: string, limit: number): string {
  return value.length <= limit ? value : `${value.slice(0, limit - 1).trimEnd()}…`;
}

// --- Message splitting -----------------------------------------------------

/** Telegram refuses anything longer; it does not truncate. */
const MESSAGE_LIMIT = 4096;

function packWith(parts: readonly string[], separator: string): readonly string[] {
  const packed: string[] = [];
  let current = '';

  for (const part of parts) {
    const candidate = current.length === 0 ? part : `${current}${separator}${part}`;
    if (candidate.length <= MESSAGE_LIMIT) {
      current = candidate;
      continue;
    }
    if (current.length > 0) packed.push(current);
    current = part;
  }

  if (current.length > 0) packed.push(current);
  return packed;
}

/**
 * Packs pre-formatted blocks into as few sendable messages as fit.
 *
 * A block is a unit that must not be broken across messages — one day of the week,
 * one shop category. A block somehow too big on its own is split on line boundaries
 * rather than dropped: a rare oversized category is still better read in two halves
 * than not at all.
 */
function packMessages(blocks: readonly string[]): readonly string[] {
  const sized = blocks.flatMap((block) =>
    block.length <= MESSAGE_LIMIT ? [block] : packWith(block.split('\n'), '\n'),
  );
  return packWith(sized, '\n\n');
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

/**
 * A marker per meal, so a day can be scanned without being read.
 *
 * The previous view opened every line with the meal name, which gave three lines the
 * same shape and forced the eye through all of them to find dinner.
 */
const MEAL_TYPE_EMOJI: Readonly<Record<MealType, string>> = {
  breakfast: '🥣',
  lunch: '🍲',
  dinner: '🍽',
};

/**
 * Leftovers sit on the bold line, beside the dish name.
 *
 * SPEC §5 makes this the one state that must read at a glance: the difference
 * between "cook this" and "reheat this" decides whether somebody starts cooking at
 * seven in the evening.
 */
const LEFTOVERS_BADGE = '♻️ залишки';

function sourceOf(
  slot: MenuSlotWithDish,
  sourceDateById: ReadonlyMap<number, IsoDate>,
): IsoDate | null {
  if (slot.coveredBySlotId === null) return null;
  return sourceDateById.get(slot.coveredBySlotId) ?? null;
}

/**
 * One meal as two lines: what it is, then the details.
 *
 * Two lines rather than one because a phone wraps a single dense line at an
 * arbitrary point, which is what made `Обід: Борщ · 45 хв · 520 ккал` unreadable in
 * a narrow chat.
 */
function mealLines(
  slot: MenuSlotWithDish,
  sourceDate: IsoDate | null,
): readonly string[] {
  const emoji = MEAL_TYPE_EMOJI[slot.mealType];
  const label = MEAL_TYPE_LABELS[slot.mealType];

  if (slot.dish === null) {
    return [`${emoji} <b>${label}</b> — нічого не заплановано`];
  }

  const name = escapeHtml(slot.dish.name);
  const kcal = formatKcal(computeDishKcal(slot.dish).perServing);

  if (slot.coveredBySlotId !== null) {
    const from = sourceDate === null ? '' : `від ${formatShortDate(sourceDate)} · `;
    return [
      `${emoji} <b>${name}</b> — ${LEFTOVERS_BADGE}`,
      `<i>${label} · ${from}тільки розігріти · ${kcal}</i>`,
    ];
  }

  return [
    `${emoji} <b>${name}</b>`,
    `<i>${label} · ${formatCookTime(slot.dish.cookTimeMin)} · ${kcal}</i>`,
  ];
}

export function todayMenu(
  date: IsoDate,
  slots: readonly MenuSlotWithDish[],
  sourceDateById: ReadonlyMap<number, IsoDate>,
): string {
  if (slots.length === 0) {
    return `На ${formatLongDate(date)} нічого не заплановано.`;
  }

  const meals = slots.map((slot) =>
    mealLines(slot, sourceOf(slot, sourceDateById)).join('\n'),
  );

  return [`📅 <b>Сьогодні</b> — ${formatLongDate(date)}`, ...meals].join('\n\n');
}

/**
 * The week as blocks: a title, then one block per day.
 *
 * Split out from `weekMenu` so the approval message can wrap the same blocks in its
 * own header and question, instead of re-splitting an already-packed string.
 */
function weekBlocks(
  weekStart: IsoDate,
  slots: readonly MenuSlotWithDish[],
  kcalByDate: ReadonlyMap<IsoDate, number>,
): readonly string[] {
  // Leftovers point at another slot of the same menu, so the map builds from here.
  const sourceDateById = new Map(slots.map((slot) => [slot.id, slot.date]));
  const dates = [...new Set(slots.map((slot) => slot.date))].sort();

  const days = dates.map((date) => {
    const daySlots = slots.filter((slot) => slot.date === date);
    const total = formatKcal(Math.round(kcalByDate.get(date) ?? 0));

    return [
      `<b>${capitalize(formatLongDate(date))}</b> · ${total}`,
      ...daySlots.flatMap((slot) => mealLines(slot, sourceOf(slot, sourceDateById))),
    ].join('\n');
  });

  return [`🗓 <b>${formatWeekTitle(weekStart)}</b>`, ...days];
}

export function weekMenu(
  weekStart: IsoDate,
  slots: readonly MenuSlotWithDish[],
  kcalByDate: ReadonlyMap<IsoDate, number>,
): readonly string[] {
  if (slots.length === 0) return [noMenuYet];
  return packMessages(weekBlocks(weekStart, slots, kcalByDate));
}

export const noMenuYet = 'Меню на цей тиждень ще немає. Складіть його на сайті.';

// --- Shopping list ---------------------------------------------------------

export type ShoppingView = {
  readonly weekStart: IsoDate;
  readonly list: ShoppingList;
  readonly checkedIngredientIds: ReadonlySet<number>;
  /** `null` when `APP_BASE_URL` is not an address Telegram can open. */
  readonly url: string | null;
};

/** Quantity exactly as the web list shows it: whole packs where we know them. */
function quantityOf(line: ShoppingLine): string {
  return line.packs === null
    ? formatAmountWithUnit(line.amount, line.unit)
    : `${line.packs.count} × ${line.packs.label}`;
}

function lineText(line: ShoppingLine, isChecked: boolean): string {
  const name = escapeHtml(line.ingredient.canonicalName);
  const body = isChecked ? `<s>${name}</s>` : name;
  return `${isChecked ? '✅' : '☐'} ${body} — ${escapeHtml(quantityOf(line))}`;
}

function categoryBlocks(
  groups: readonly ShoppingGroup[],
  checked: ReadonlySet<number>,
): readonly string[] {
  return groups.map((group) =>
    [
      `<b>${CATEGORY_LABELS[group.category]}</b>`,
      ...group.lines.map((line) => lineText(line, checked.has(line.ingredient.id))),
    ].join('\n'),
  );
}

export const nothingToBuy = 'Купувати нічого не потрібно — усе вже є вдома.';

/**
 * The whole list, in shop-walk order, with the ticks as they stand right now.
 *
 * The bot used to send a bare "Відкрити" link and nothing else, which on a
 * deployment with no public address left the reader with neither a list nor a
 * checklist. The list is the thing being asked for, so the list is what is sent; the
 * web link is an extra, and only when it leads somewhere.
 */
export function shoppingListMessages(view: ShoppingView): readonly string[] {
  const { list, checkedIngredientIds: checked } = view;

  const buyLines = list.buy.flatMap((group) => group.lines);
  const doneCount = buyLines.filter((line) => checked.has(line.ingredient.id)).length;

  const header = [
    '🛒 <b>Список покупок</b>',
    `<i>${formatWeekTitle(view.weekStart)} · ${pluralizePositions(list.lineCount)}</i>`,
    ...(buyLines.length === 0 ? [] : [`Куплено ${doneCount} з ${buyLines.length}.`]),
  ].join('\n');

  if (list.lineCount === 0) return [`${header}\n\n${nothingToBuy}`];

  const webLink =
    view.url === null ? [] : [`🌐 <a href="${view.url}">Відкрити список на сайті</a>`];

  return packMessages([
    header,
    ...(buyLines.length === 0 ? [] : ['🛍 <b>Купити</b>']),
    ...categoryBlocks(list.buy, checked),
    ...(list.pantry.length === 0 ? [] : ['🏠 <b>Перевірити вдома</b>']),
    ...categoryBlocks(list.pantry, checked),
    ...webLink,
  ]);
}

/** One tickable position, flattened out of the grouped list in reading order. */
export type ShoppingEntry = {
  readonly ingredientId: number;
  /** Raw text: escaped for the message, left alone for the button label. */
  readonly name: string;
  readonly quantity: string;
};

/**
 * The list as a flat, stably ordered sequence — the order the checklist pages in.
 *
 * Lives here rather than in the handler because the entries carry display strings,
 * and a handler has no business formatting a quantity.
 */
export function shoppingEntries(list: ShoppingList): readonly ShoppingEntry[] {
  const fromGroups = (groups: readonly ShoppingGroup[]): readonly ShoppingEntry[] =>
    groups.flatMap((group) =>
      group.lines.map((line) => ({
        ingredientId: line.ingredient.id,
        name: line.ingredient.canonicalName,
        quantity: quantityOf(line),
      })),
    );

  return [...fromGroups(list.buy), ...fromGroups(list.pantry)];
}

/** Inline-button labels are plain text — no HTML, and a hard length budget. */
const BUTTON_LABEL_LIMIT = 42;

export function shoppingButtonLabel(entry: ShoppingEntry, isChecked: boolean): string {
  const mark = isChecked ? '✅' : '☐';
  return `${mark} ${truncate(`${entry.name} — ${entry.quantity}`, BUTTON_LABEL_LIMIT)}`;
}

export const shoppingPrevPage = '◀ Назад';
export const shoppingNextPage = 'Далі ▶';

/**
 * "Замінити страву" picker button: "пт, 7 серп. · Обід · Борщ".
 *
 * The handler used to build this inline as `date.slice(8, 10)` plus
 * `mealType.slice(0, 3)`, which rendered "07 lun · Борщ" — a bare day number and an
 * English fragment, in a bot whose every other word is Ukrainian.
 */
export function slotButtonLabel(slot: MenuSlotWithDish): string {
  const name = slot.dish === null ? '—' : slot.dish.name;
  return truncate(
    `${formatShortDate(slot.date)} · ${MEAL_TYPE_LABELS[slot.mealType]} · ${name}`,
    BUTTON_LABEL_LIMIT,
  );
}

export type ShoppingChecklistPage = {
  readonly entries: readonly ShoppingEntry[];
  readonly checkedIngredientIds: ReadonlySet<number>;
  /** Zero-based; shown to the reader one-based. */
  readonly pageIndex: number;
  readonly pageCount: number;
};

/**
 * One page of the tickable checklist.
 *
 * Paged because forty-one positions cannot be forty-one buttons: Telegram would
 * render a keyboard taller than the screen, and the message would be unusable in the
 * one place it matters — standing in the shop.
 */
export function shoppingChecklist(page: ShoppingChecklistPage): string {
  const lines = page.entries.map((entry) => {
    const isChecked = page.checkedIngredientIds.has(entry.ingredientId);
    const name = escapeHtml(entry.name);
    const body = isChecked ? `<s>${name}</s>` : name;
    return `${isChecked ? '✅' : '☐'} ${body} — ${escapeHtml(entry.quantity)}`;
  });

  return [
    '✅ <b>Відмічайте куплене</b>',
    `<i>Сторінка ${page.pageIndex + 1} з ${page.pageCount} · натисніть кнопку нижче</i>`,
    '',
    ...lines,
  ].join('\n');
}

// --- Reminders -------------------------------------------------------------

export const recipeButton = '📖 Рецепт';

export function mealReminder(
  slot: MenuSlotWithDish,
  sourceDate: IsoDate | null,
): string {
  const emoji = MEAL_TYPE_EMOJI[slot.mealType];
  const label = MEAL_TYPE_LABELS[slot.mealType];

  if (slot.dish === null) {
    return `${emoji} <b>${label}</b> — нічого не заплановано.`;
  }

  const dish = slot.dish;
  const name = escapeHtml(dish.name);
  const kcal = formatKcal(computeDishKcal(dish).perServing);

  // SPEC §9: leftovers get different copy. Nothing to cook is the whole point.
  if (slot.coveredBySlotId !== null) {
    const from = sourceDate === null ? '' : `від ${formatShortDate(sourceDate)} · `;
    return [
      `${emoji} <b>${name}</b> — ${LEFTOVERS_BADGE}`,
      `<i>${label} · ${from}${kcal} на порцію</i>`,
      '',
      '🔥 Готувати не треба — тільки розігріти.',
    ].join('\n');
  }

  const ingredients = dish.ingredients
    .filter((line) => !line.isOptional)
    .map(
      (line) =>
        `· ${escapeHtml(line.ingredient.canonicalName)} — ` +
        formatAmountWithUnit(line.amount, line.unit),
    );

  // The link is repeated in the text because a url button is only possible for
  // https, and a recipe stored as plain http would otherwise disappear entirely.
  const recipe =
    dish.recipeUrl === null
      ? []
      : ['', `${recipeButton}: <a href="${escapeHtml(dish.recipeUrl)}">відкрити</a>`];

  return [
    `${emoji} <b>${name}</b>`,
    `<i>${label} · ${formatCookTime(dish.cookTimeMin)} · ${kcal} на порцію</i>`,
    ...(ingredients.length === 0 ? [] : ['', '<b>Потрібно:</b>', ...ingredients]),
    ...recipe,
  ].join('\n');
}

export function prepAheadReminder(
  entries: readonly { readonly mealType: MealType; readonly dishName: string; readonly hours: number }[],
): string {
  const lines = entries.map(
    (entry) =>
      `${MEAL_TYPE_EMOJI[entry.mealType]} <b>${escapeHtml(entry.dishName)}</b>\n` +
      `<i>${MEAL_TYPE_LABELS[entry.mealType]} · за ${entry.hours} год</i>`,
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
): readonly string[] {
  return packMessages([
    '📅 <b>Меню на наступний тиждень</b>',
    ...weekBlocks(weekStart, slots, kcalByDate),
    'Підходить?',
  ]);
}

export function approvalRecorded(state: {
  readonly approvedCount: number;
  readonly required: number;
}): string {
  const remaining = Math.max(0, state.required - state.approvedCount);
  if (remaining === 0) return '✅ Обидва підтвердили.';
  return `✅ Прийнято. Чекаємо ще ${remaining}.`;
}

export function menuApproved(url: string | null): string {
  return [
    '🎉 <b>Меню затверджено.</b>',
    '',
    'Список покупок — команда /shopping.',
    ...(url === null ? [] : [`🌐 <a href="${url}">Відкрити на сайті</a>`]),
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
  const name = slot.dish === null ? '—' : `<b>${escapeHtml(slot.dish.name)}</b>`;
  return [
    `🔄 ${name}`,
    `<i>${capitalize(formatLongDate(slot.date))} · ${MEAL_TYPE_LABELS[slot.mealType]}</i>`,
  ].join('\n');
}

export const menuRegenerated = '🔄 Склав інший варіант.';

// --- Ratings ---------------------------------------------------------------

export const ratePrompt = 'Що оцінюємо?';

export function rateAsk(dishName: string): string {
  return `Як вам «<b>${escapeHtml(dishName)}</b>»?`;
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
