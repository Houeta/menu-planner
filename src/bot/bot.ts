import { Bot, InlineKeyboard, type Context } from 'grammy';

import type { IsoDate } from '@/domain/dates';
import {
  MEAL_TYPES,
  isMealType,
  type Dish,
  type MealType,
  type MenuSlotWithDish,
} from '@/domain/types';
import { today } from '@/lib/clock';
import { getEnv, requireSecret } from '@/lib/env';
import { listDishes } from '@/services/dishes';
import { isServiceError } from '@/services/errors';
import {
  approveMenu,
  getCurrentMenu,
  getMenuById,
  replaceSlot,
  type MenuWithTotals,
} from '@/services/menus';
import { rateDishById } from '@/services/ratings';
import {
  getShoppingList,
  setShoppingCheck,
  type MenuShoppingList,
} from '@/services/shopping';
import { bindChatByCode, findUserByChatId } from '@/services/users';
import * as messages from './messages';
import { sendDishMessage } from './photos';

/**
 * Telegram bot (SPEC §9) — a thin wrapper over `services/`, like the MCP layer.
 *
 * The approval flow is the reason this exists. SPEC §9 is explicit that the bot must
 * be where the menu gets approved, not merely a notifier: planning does not happen
 * because it requires going somewhere, and a chat message removes that.
 */

/** Callback payloads stay well inside Telegram's 64-byte limit. */
const CALLBACK = {
  approve: (menuId: number) => `ap:${menuId}`,
  regenerate: (menuId: number) => `rg:${menuId}`,
  slotList: (menuId: number) => `sl:${menuId}`,
  slotReplace: (menuId: number, date: IsoDate, mealType: MealType) =>
    `sr:${menuId}:${date}:${mealType}`,
  ratePick: (dishId: number) => `rp:${dishId}`,
  rateScore: (dishId: number, score: number) => `rs:${dishId}:${score}`,
  /**
   * `isChecked` is the state the press should PRODUCE, not a flip.
   *
   * Two people shop from the same list, so the stored value can change between the
   * moment a keyboard is drawn and the moment a button on it is pressed. Flipping
   * whatever is stored then does the opposite of what the button says: a person
   * pressing "☐ Молоко" to mark it bought would un-tick what the other one just
   * ticked. Sending the intent instead makes the press idempotent.
   */
  shoppingCheck: (menuId: number, ingredientId: number, page: number, isChecked: boolean) =>
    `sc:${menuId}:${ingredientId}:${page}:${isChecked ? 1 : 0}`,
  shoppingPage: (menuId: number, page: number) => `sp:${menuId}:${page}`,
} as const;

const MAX_RATE_CHOICES = 8;

/** Tickable positions per checklist page — more and the keyboard outgrows a phone. */
const SHOPPING_PAGE_SIZE = 8;

export function approvalKeyboard(menuId: number): InlineKeyboard {
  return new InlineKeyboard()
    .text('✅ Підходить', CALLBACK.approve(menuId))
    .text('🔄 Інший варіант', CALLBACK.regenerate(menuId))
    .row()
    .text('✏️ Замінити страву', CALLBACK.slotList(menuId));
}

/**
 * A tappable recipe link, when there is one Telegram will accept.
 *
 * Telegram refuses a url button that is not http(s), and `domain/images.ts` already
 * establishes that plain http is not worth storing — so https only, and the reminder
 * text carries the link as well for everything else.
 */
export function recipeKeyboard(dish: Dish | null): InlineKeyboard | undefined {
  const url = dish?.recipeUrl ?? null;
  if (url === null || !url.startsWith('https://')) return undefined;
  return new InlineKeyboard().url(messages.recipeButton, url);
}

function slotKeyboard(menu: MenuWithTotals): InlineKeyboard {
  const keyboard = new InlineKeyboard();

  for (const slot of menu.slots) {
    // Leftovers and locked slots are not replaceable.
    if (slot.coveredBySlotId !== null || slot.isLocked || slot.dish === null) continue;

    keyboard
      .text(
        messages.slotButtonLabel(slot),
        CALLBACK.slotReplace(menu.id, slot.date, slot.mealType),
      )
      .row();
  }

  return keyboard;
}

function sourceDates(menu: MenuWithTotals): ReadonlyMap<number, IsoDate> {
  return new Map(menu.slots.map((slot) => [slot.id, slot.date]));
}

/**
 * Hosts that exist only on the machine or the LAN the app runs on.
 *
 * Includes the RFC1918 ranges and link-local, because `APP_BASE_URL` on a home
 * deployment is routinely `http://192.168.x.x:3000`.
 */
const PRIVATE_HOST =
  /^(localhost|0\.0\.0\.0|127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|169\.254\.|\[?::1\]?$)/i;

function isReachableFromAPhone(hostname: string): boolean {
  if (PRIVATE_HOST.test(hostname)) return false;
  // `nas.local` is mDNS, and a bare `menu-planner` only resolves on one network.
  if (hostname.endsWith('.local')) return false;
  return hostname.includes('.');
}

/**
 * The web list's address — or `null` when it would lead nowhere.
 *
 * `APP_BASE_URL` defaults to `http://localhost:3000`, and a message telling somebody
 * to tap "Відкрити" on a link their phone cannot resolve is worse than no link: it
 * reads as the app being broken. When the base is not addressable the bot sends the
 * list itself and says nothing about a website.
 */
export function shoppingUrl(menuId: number): string | null {
  try {
    const url = new URL(`/menu/${menuId}/shopping`, getEnv().APP_BASE_URL);
    return isReachableFromAPhone(url.hostname) ? url.toString() : null;
  } catch {
    return null;
  }
}

/** The chat id travels with the user so a handler can send outside `ctx.reply`. */
type BoundUser = { readonly id: number; readonly chatId: number };

/**
 * Resolves the sender to a user, or replies with the binding instructions.
 *
 * A chat that is not bound has no identity, so it cannot be attributed a rating or an
 * approval — answering with instructions is the only correct response.
 */
async function requireBoundUser(ctx: Context): Promise<BoundUser | null> {
  const chatId = ctx.chat?.id;
  if (chatId === undefined) return null;

  const user = await findUserByChatId(String(chatId));
  if (user === null) {
    await ctx.reply(messages.notBound, { parse_mode: 'HTML' });
    return null;
  }
  return { id: user.id, chatId };
}

function todaySlots(menu: MenuWithTotals, date: IsoDate): readonly MenuSlotWithDish[] {
  return menu.slots.filter((slot) => slot.date === date);
}

/**
 * Sends a view that may not fit in one message, keeping the buttons at the bottom.
 *
 * The keyboard goes on the LAST message on purpose: an inline keyboard attached to
 * the first of three messages ends up scrolled off screen above the content it acts
 * on.
 */
async function replyAll(
  ctx: Context,
  chunks: readonly string[],
  keyboard?: InlineKeyboard,
): Promise<void> {
  for (const [index, chunk] of chunks.entries()) {
    const isLast = index === chunks.length - 1;
    await ctx.reply(chunk, {
      parse_mode: 'HTML',
      link_preview_options: { is_disabled: true },
      ...(isLast && keyboard !== undefined ? { reply_markup: keyboard } : {}),
    });
  }
}

type ChecklistView = { readonly text: string; readonly keyboard: InlineKeyboard };

/**
 * One page of the shopping checklist, text and buttons together.
 *
 * Pure and synchronous over an already-loaded list, so the command path renders from
 * the read it has already done and only the callbacks pay for a reload.
 */
function renderChecklist(
  page: number,
  data: MenuShoppingList,
): ChecklistView | null {
  const entries = messages.shoppingEntries(data.list);
  if (entries.length === 0) return null;

  const pageCount = Math.ceil(entries.length / SHOPPING_PAGE_SIZE);
  // A stale button from an older, longer list must not scroll off the end.
  const pageIndex = Math.min(Math.max(page, 0), pageCount - 1);
  const start = pageIndex * SHOPPING_PAGE_SIZE;
  const pageEntries = entries.slice(start, start + SHOPPING_PAGE_SIZE);

  const keyboard = new InlineKeyboard();
  for (const entry of pageEntries) {
    const isChecked = data.checkedIngredientIds.has(entry.ingredientId);
    keyboard
      .text(
        messages.shoppingButtonLabel(entry, isChecked),
        CALLBACK.shoppingCheck(data.menu.id, entry.ingredientId, pageIndex, !isChecked),
      )
      .row();
  }

  if (pageIndex > 0) {
    keyboard.text(messages.shoppingPrevPage, CALLBACK.shoppingPage(data.menu.id, pageIndex - 1));
  }
  if (pageIndex < pageCount - 1) {
    keyboard.text(messages.shoppingNextPage, CALLBACK.shoppingPage(data.menu.id, pageIndex + 1));
  }

  return {
    text: messages.shoppingChecklist({
      entries: pageEntries,
      checkedIngredientIds: data.checkedIngredientIds,
      pageIndex,
      pageCount,
    }),
    keyboard,
  };
}

/** Redraws the checklist in place, so ticking does not fill the chat with copies. */
async function editChecklist(ctx: Context, menuId: number, page: number): Promise<void> {
  const view = renderChecklist(page, await getShoppingList(menuId));
  if (view === null) return;

  try {
    await ctx.editMessageText(view.text, {
      parse_mode: 'HTML',
      reply_markup: view.keyboard,
    });
  } catch (error) {
    /*
     * Telegram answers 400 "message is not modified" when a redraw is byte-identical,
     * which is now a NORMAL outcome: pressing a button whose state the other person
     * had already applied is a no-op by design. Anything else is a real failure and
     * must still surface.
     */
    const description = error instanceof Error ? error.message : String(error);
    if (!description.includes('message is not modified')) throw error;
  }
}

export function createBot(): Bot {
  const token = requireSecret('TELEGRAM_BOT_TOKEN', 'Telegram-бот');
  const bot = new Bot(token);

  // --- Binding -------------------------------------------------------------

  bot.command('start', async (ctx) => {
    const code = ctx.match.trim();
    const chatId = ctx.chat.id;

    if (code.length === 0) {
      await ctx.reply(messages.startWithoutCode, { parse_mode: 'HTML' });
      return;
    }

    try {
      const user = await bindChatByCode(code, String(chatId));
      await ctx.reply(messages.boundSuccessfully(user), { parse_mode: 'HTML' });
    } catch (error) {
      if (isServiceError(error)) {
        await ctx.reply(messages.bindFailed(error.message), { parse_mode: 'HTML' });
        return;
      }
      throw error;
    }
  });

  // --- Read-only commands --------------------------------------------------

  bot.command('today', async (ctx) => {
    if ((await requireBoundUser(ctx)) === null) return;

    const date = today();
    const menu = await getCurrentMenu(date);
    if (menu === null) {
      await ctx.reply(messages.noMenuYet);
      return;
    }

    await ctx.reply(messages.todayMenu(date, todaySlots(menu, date), sourceDates(menu)), {
      parse_mode: 'HTML',
    });
  });

  bot.command('menu', async (ctx) => {
    if ((await requireBoundUser(ctx)) === null) return;

    const menu = await getCurrentMenu(today());
    if (menu === null) {
      await ctx.reply(messages.noMenuYet);
      return;
    }

    await replyAll(ctx, messages.weekMenu(menu.weekStart, menu.slots, menu.kcalByDate));
  });

  bot.command('shopping', async (ctx) => {
    if ((await requireBoundUser(ctx)) === null) return;

    const menu = await getCurrentMenu(today());
    if (menu === null) {
      await ctx.reply(messages.noMenuYet);
      return;
    }

    const data = await getShoppingList(menu.id);

    await replyAll(
      ctx,
      messages.shoppingListMessages({
        weekStart: menu.weekStart,
        list: data.list,
        checkedIngredientIds: data.checkedIngredientIds,
        url: shoppingUrl(menu.id),
      }),
    );

    // The checklist is its own message: it is edited in place as things are ticked
    // off, and rewriting the whole list on every tap would be unreadable.
    const view = renderChecklist(0, data);
    if (view !== null) {
      await ctx.reply(view.text, { parse_mode: 'HTML', reply_markup: view.keyboard });
    }
  });

  bot.command('rate', async (ctx) => {
    if ((await requireBoundUser(ctx)) === null) return;

    // Offer what was actually planned this week — rating a dish nobody cooked is noise.
    const menu = await getCurrentMenu(today());
    const planned = new Set(
      (menu?.slots ?? []).flatMap((slot) => (slot.dish === null ? [] : [slot.dish.id])),
    );

    const candidates = (await listDishes())
      .filter((summary) => planned.has(summary.dish.id))
      .slice(0, MAX_RATE_CHOICES);

    if (candidates.length === 0) {
      await ctx.reply(messages.nothingToRate);
      return;
    }

    const keyboard = new InlineKeyboard();
    for (const summary of candidates) {
      keyboard.text(summary.dish.name.slice(0, 30), CALLBACK.ratePick(summary.dish.id)).row();
    }

    await ctx.reply(messages.ratePrompt, { reply_markup: keyboard });
  });

  // --- Approval and rating callbacks --------------------------------------

  bot.on('callback_query:data', async (ctx) => {
    const user = await requireBoundUser(ctx);
    if (user === null) {
      await ctx.answerCallbackQuery();
      return;
    }

    const [action, ...rest] = ctx.callbackQuery.data.split(':');

    try {
      switch (action) {
        case 'ap': {
          const state = await approveMenu(Number(rest[0]), user.id);
          await ctx.answerCallbackQuery(
            messages.approvalRecorded({
              approvedCount: state.approvedBy.length,
              required: state.required,
            }),
          );

          if (state.isApproved) {
            await ctx.reply(messages.menuApproved(shoppingUrl(state.menu.id)), {
              parse_mode: 'HTML',
              link_preview_options: { is_disabled: true },
            });
          }
          return;
        }

        case 'sc': {
          const menuId = Number(rest[0]);
          const ingredientId = Number(rest[1]);
          const page = Number(rest[2] ?? 0);
          if (!Number.isInteger(menuId) || !Number.isInteger(ingredientId)) return;

          /*
           * Set, do not flip.
           *
           * The button carries the state it should produce. Reading the stored value
           * and inverting it looked more careful and was the opposite: while both
           * people are in the shop, the other one may have ticked this very item
           * between the keyboard being drawn and this press — and flipping would then
           * un-tick something that had just been bought, which is how an item gets
           * bought twice or not at all.
           */
          await setShoppingCheck(menuId, ingredientId, rest[3] === '1');

          await ctx.answerCallbackQuery();
          await editChecklist(ctx, menuId, Number.isInteger(page) ? page : 0);
          return;
        }

        case 'sp': {
          const menuId = Number(rest[0]);
          const page = Number(rest[1]);
          if (!Number.isInteger(menuId) || !Number.isInteger(page)) return;

          await ctx.answerCallbackQuery();
          await editChecklist(ctx, menuId, page);
          return;
        }

        case 'rg': {
          // "Another option" regenerates the week from the same parameters.
          const { generateAndSaveMenu } = await import('@/services/menus');
          const menuId = Number(rest[0]);
          const existing = await getMenuById(menuId);
          if (existing === null) return;

          const regenerated = await generateAndSaveMenu(
            existing.params,
            Math.floor(Math.random() * 2_147_483_647),
          );

          await ctx.answerCallbackQuery(messages.menuRegenerated);
          await replyAll(
            ctx,
            messages.weeklyPlanProposal(
              regenerated.weekStart,
              regenerated.slots,
              regenerated.kcalByDate,
            ),
            approvalKeyboard(regenerated.id),
          );
          return;
        }

        case 'sl': {
          const menu = await getMenuById(Number(rest[0]));
          if (menu === null) return;

          await ctx.answerCallbackQuery();
          await ctx.reply(messages.slotPickerPrompt(), { reply_markup: slotKeyboard(menu) });
          return;
        }

        case 'sr': {
          const [rawMenuId, date, rawMealType] = rest;
          if (date === undefined || !isMealType(rawMealType)) return;

          const menu = await replaceSlot(
            Number(rawMenuId),
            date,
            rawMealType,
            null,
            Math.floor(Math.random() * 2_147_483_647),
          );

          const slot = menu.slots.find(
            (candidate) => candidate.date === date && candidate.mealType === rawMealType,
          );

          await ctx.answerCallbackQuery();
          if (slot !== undefined) {
            await ctx.reply(messages.slotReplaced(slot), { parse_mode: 'HTML' });
          }
          return;
        }

        case 'rp': {
          const dishId = Number(rest[0]);
          const detail = (await listDishes({ includeArchived: true })).find(
            (summary) => summary.dish.id === dishId,
          );
          if (detail === undefined) return;

          const keyboard = new InlineKeyboard();
          for (const score of [1, 2, 3, 4, 5]) {
            keyboard.text(String(score), CALLBACK.rateScore(dishId, score));
          }

          await ctx.answerCallbackQuery();
          // With the photo above the scores, "яка це була страва" answers itself.
          await sendDishMessage(ctx.api, user.chatId, messages.rateAsk(detail.dish.name), {
            imageUrl: detail.dish.imageUrl,
            replyMarkup: keyboard,
          });
          return;
        }

        case 'rs': {
          const dishId = Number(rest[0]);
          const score = Number(rest[1]);
          await rateDishById({ userId: user.id, dishId, score });

          const detail = (await listDishes({ includeArchived: true })).find(
            (summary) => summary.dish.id === dishId,
          );

          await ctx.answerCallbackQuery();
          await ctx.reply(messages.rateRecorded(detail?.dish.name ?? '', score), {
            parse_mode: 'HTML',
          });
          return;
        }

        default:
          await ctx.answerCallbackQuery();
      }
    } catch (error) {
      if (isServiceError(error)) {
        await ctx.answerCallbackQuery(error.message.slice(0, 200));
        return;
      }
      throw error;
    }
  });

  bot.on('message:text', async (ctx) => {
    if ((await requireBoundUser(ctx)) === null) return;
    await ctx.reply(messages.unknownCommand, { parse_mode: 'HTML' });
  });

  bot.catch((error) => {
    console.error('Telegram handler failed:', error.error);
  });

  return bot;
}

/**
 * One bot instance per process.
 *
 * grammY needs `init()` before handling webhook updates, and the app is
 * single-process by design (SPEC §14), so a module-level singleton is right — a new
 * Bot per request would re-fetch the bot's own identity from Telegram every time.
 */
let cached: Bot | null = null;
let initialised: Promise<Bot> | null = null;

export function getBot(): Promise<Bot> {
  initialised ??= (async () => {
    cached ??= createBot();
    await cached.init();
    return cached;
  })();
  return initialised;
}

export function isBotConfigured(): boolean {
  const token = getEnv().TELEGRAM_BOT_TOKEN;
  return typeof token === 'string' && token.length > 0;
}

export { MEAL_TYPES };
