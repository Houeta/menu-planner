import { Bot, InlineKeyboard, type Context } from 'grammy';

import type { IsoDate } from '@/domain/dates';
import { MEAL_TYPES, isMealType, type MealType, type MenuSlotWithDish } from '@/domain/types';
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
import { getShoppingList } from '@/services/shopping';
import { bindChatByCode, findUserByChatId } from '@/services/users';
import * as messages from './messages';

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
} as const;

const MAX_RATE_CHOICES = 8;

export function approvalKeyboard(menuId: number): InlineKeyboard {
  return new InlineKeyboard()
    .text('✅ Підходить', CALLBACK.approve(menuId))
    .text('🔄 Інший варіант', CALLBACK.regenerate(menuId))
    .row()
    .text('✏️ Замінити страву', CALLBACK.slotList(menuId));
}

function slotKeyboard(menu: MenuWithTotals): InlineKeyboard {
  const keyboard = new InlineKeyboard();

  for (const slot of menu.slots) {
    // Leftovers and locked slots are not replaceable.
    if (slot.coveredBySlotId !== null || slot.isLocked || slot.dish === null) continue;

    keyboard
      .text(
        `${slot.date.slice(8, 10)} ${slot.mealType.slice(0, 3)} · ${slot.dish.name.slice(0, 18)}`,
        CALLBACK.slotReplace(menu.id, slot.date, slot.mealType),
      )
      .row();
  }

  return keyboard;
}

function sourceDates(menu: MenuWithTotals): ReadonlyMap<number, IsoDate> {
  return new Map(menu.slots.map((slot) => [slot.id, slot.date]));
}

/** Shopping-list URL, built from the configured public base. */
export function shoppingUrl(menuId: number): string {
  return new URL(`/menu/${menuId}/shopping`, getEnv().APP_BASE_URL).toString();
}

/**
 * Resolves the sender to a user, or replies with the binding instructions.
 *
 * A chat that is not bound has no identity, so it cannot be attributed a rating or an
 * approval — answering with instructions is the only correct response.
 */
async function requireBoundUser(ctx: Context): Promise<{ id: number; name: string } | null> {
  const chatId = ctx.chat?.id;
  if (chatId === undefined) return null;

  const user = await findUserByChatId(String(chatId));
  if (user === null) {
    await ctx.reply(messages.notBound, { parse_mode: 'HTML' });
    return null;
  }
  return { id: user.id, name: user.name };
}

function todaySlots(menu: MenuWithTotals, date: IsoDate): readonly MenuSlotWithDish[] {
  return menu.slots.filter((slot) => slot.date === date);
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

    await ctx.reply(messages.weekMenu(menu.weekStart, menu.slots, menu.kcalByDate), {
      parse_mode: 'HTML',
    });
  });

  bot.command('shopping', async (ctx) => {
    if ((await requireBoundUser(ctx)) === null) return;

    const menu = await getCurrentMenu(today());
    if (menu === null) {
      await ctx.reply(messages.noMenuYet);
      return;
    }

    const { list } = await getShoppingList(menu.id);
    await ctx.reply(messages.shoppingLink(shoppingUrl(menu.id), list.lineCount), {
      parse_mode: 'HTML',
      link_preview_options: { is_disabled: true },
    });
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
          await ctx.reply(
            messages.weeklyPlanProposal(
              regenerated.weekStart,
              regenerated.slots,
              regenerated.kcalByDate,
            ),
            { parse_mode: 'HTML', reply_markup: approvalKeyboard(regenerated.id) },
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
          await ctx.reply(messages.rateAsk(detail.dish.name), { reply_markup: keyboard });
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
