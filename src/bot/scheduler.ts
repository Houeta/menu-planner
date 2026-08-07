import type { InlineKeyboard } from 'grammy';
import { schedule, type ScheduledTask } from 'node-cron';

import { addDays, startOfNextWeek, startOfWeek } from '@/domain/dates';
import {
  findDueMealReminders,
  findDuePrepAheadReminders,
  isApprovalNudgeDue,
  isWeeklyPlanDue,
  type ReminderRecipient,
} from '@/domain/reminders';
import type { MealType, MenuSlotWithDish } from '@/domain/types';
import { appTimeZone, dateInZone, timeInZone } from '@/lib/clock';
import { getEnv } from '@/lib/env';
import { DEFAULT_GENERATE_FORM } from '@/schemas/menu';
import { MEAL_TYPES } from '@/domain/types';
import {
  generateAndSaveMenu,
  getApprovalState,
  getCurrentMenu,
  getMenuByWeek,
  listMenus,
} from '@/services/menus';
import { listBoundUsers } from '@/services/users';
import { approvalKeyboard, getBot, isBotConfigured, recipeKeyboard } from './bot';
import * as messages from './messages';
import { sendDishMessage } from './photos';

/**
 * The scheduler (SPEC §9).
 *
 * ALL time matching happens here, in one `runTick`, and both trigger paths call it:
 * `node-cron` running every minute in-process, or an external CronJob POSTing
 * `/api/cron/tick`. SPEC §9 asks for both behind an env flag — expressing the schedule
 * once and driving it from either side is the only way they can be guaranteed to
 * behave the same.
 *
 * That is why `SCHEDULE_*` settings are times of day rather than cron expressions: a
 * cron expression cannot be evaluated by the tick without reimplementing a parser.
 */

export type TickReport = {
  readonly wallClock: string;
  readonly date: string;
  readonly mealRemindersSent: number;
  readonly prepAheadRemindersSent: number;
  readonly weeklyPlanGenerated: boolean;
  readonly approvalNudgesSent: number;
  readonly skipped: readonly string[];
};

function toRecipients(
  users: readonly Awaited<ReturnType<typeof listBoundUsers>>[number][],
): readonly ReminderRecipient[] {
  return users.flatMap((user) =>
    user.telegramChatId === null
      ? []
      : [
          {
            userId: user.id,
            chatId: user.telegramChatId,
            notifyBreakfast: user.notifyBreakfast,
            notifyLunch: user.notifyLunch,
            notifyDinner: user.notifyDinner,
          },
        ],
  );
}

function plannedMealTypes(slots: readonly MenuSlotWithDish[]): readonly MealType[] {
  return MEAL_TYPES.filter((mealType) =>
    slots.some((slot) => slot.mealType === mealType && slot.dish !== null),
  );
}

async function send(
  chatId: string,
  text: string,
  keyboard?: InlineKeyboard,
): Promise<void> {
  const bot = await getBot();
  await bot.api.sendMessage(chatId, text, {
    parse_mode: 'HTML',
    link_preview_options: { is_disabled: true },
    ...(keyboard === undefined ? {} : { reply_markup: keyboard }),
  });
}

/**
 * Sends a view that did not fit in one message, buttons on the last part.
 *
 * A week of menu can exceed Telegram's 4096-character limit, and an over-long
 * message is refused rather than trimmed — so the proposal arrives in parts, with
 * «Підходить» underneath the final one where it can be seen.
 */
async function sendAll(
  chatId: string,
  chunks: readonly string[],
  keyboard?: InlineKeyboard,
): Promise<void> {
  for (const [index, chunk] of chunks.entries()) {
    await send(chatId, chunk, index === chunks.length - 1 ? keyboard : undefined);
  }
}

/**
 * Generation parameters for the automatic weekly plan.
 *
 * Reuses the most recent menu's stored parameters — that is exactly what
 * `menus.params` exists for (SPEC §3: "for repeat") — and falls back to the form
 * defaults on a first run.
 */
async function weeklyPlanParams(weekStart: string): Promise<Record<string, unknown>> {
  const previous = [...(await listMenus())].sort((a, b) =>
    b.weekStart.localeCompare(a.weekStart),
  )[0];

  const base =
    previous === undefined
      ? {
          slots: MEAL_TYPES.map((mealType) => ({ mealType, enabled: true })),
          ...DEFAULT_GENERATE_FORM,
        }
      : previous.params;

  return { ...base, weekStart };
}

/**
 * One scheduling tick. Safe to call every minute from either trigger.
 *
 * Never throws: a failed send must not stop the other reminders, and an exception here
 * would take down the cron task for the rest of the process's life.
 */
export async function runTick(now: Date = new Date()): Promise<TickReport> {
  const zone = appTimeZone();
  const wallClock = timeInZone(now, zone);
  const date = dateInZone(now, zone);
  const env = getEnv();
  const skipped: string[] = [];

  let mealRemindersSent = 0;
  let prepAheadRemindersSent = 0;
  let approvalNudgesSent = 0;
  let weeklyPlanGenerated = false;

  const canSend = isBotConfigured();
  if (!canSend) skipped.push('bot_not_configured');

  const recipients = toRecipients([...(await listBoundUsers())]);
  if (recipients.length === 0) skipped.push('no_bound_chats');

  const planWindow = {
    wallClock,
    date,
    at: env.SCHEDULE_WEEKLY_PLAN_AT,
    weekday: env.SCHEDULE_WEEKLY_PLAN_WEEKDAY,
  };

  // --- Weekly plan -------------------------------------------------------
  if (isWeeklyPlanDue(planWindow)) {
    const weekStart = startOfNextWeek(date);
    try {
      const menu = await generateAndSaveMenu(
        await weeklyPlanParams(weekStart),
        Math.floor(Math.random() * 2_147_483_647),
      );
      weeklyPlanGenerated = true;

      if (canSend) {
        for (const recipient of recipients) {
          await sendAll(
            recipient.chatId,
            messages.weeklyPlanProposal(menu.weekStart, menu.slots, menu.kcalByDate),
            approvalKeyboard(menu.id),
          );
        }
      }
    } catch (error) {
      console.error('Weekly plan generation failed:', error);
      skipped.push('weekly_plan_failed');
    }
  }

  // --- 24-hour approval nudge -------------------------------------------
  if (canSend && isApprovalNudgeDue(planWindow)) {
    // "The day after the plan, at the same time" — see domain/reminders.ts.
    const pending = await getMenuByWeek(startOfWeek(addDays(date, 6)));
    if (pending !== null) {
      const state = await getApprovalState(pending.id);
      if (!state.isApproved) {
        for (const recipient of recipients) {
          await send(recipient.chatId, messages.approvalNudge, approvalKeyboard(pending.id));
          approvalNudgesSent += 1;
        }
      }
    }
  }

  // --- Meal reminders ----------------------------------------------------
  const menu = await getCurrentMenu(date);
  if (canSend && menu !== null) {
    const todaySlots = menu.slots.filter((slot) => slot.date === date);
    const sourceDateById = new Map(menu.slots.map((slot) => [slot.id, slot.date]));

    const due = findDueMealReminders({
      wallClock,
      date,
      recipients,
      plannedMealTypes: plannedMealTypes(todaySlots),
    });

    for (const reminder of due) {
      const slot = todaySlots.find((candidate) => candidate.mealType === reminder.mealType);
      if (slot === undefined) continue;

      const sourceDate =
        slot.coveredBySlotId === null
          ? null
          : sourceDateById.get(slot.coveredBySlotId) ?? null;

      try {
        // A reminder with a picture of the dish is sent as a photo, not as text
        // with a file attached — see `bot/photos.ts` for why the bytes travel with
        // the message instead of a URL pointing back at this app.
        const bot = await getBot();
        await sendDishMessage(
          bot.api,
          reminder.chatId,
          messages.mealReminder(slot, sourceDate),
          { imageUrl: slot.dish?.imageUrl ?? null, replyMarkup: recipeKeyboard(slot.dish) },
        );
        mealRemindersSent += 1;
      } catch (error) {
        console.error('Meal reminder failed:', error);
      }
    }
  }

  // --- Prep-ahead, the evening before ------------------------------------
  if (canSend) {
    const tomorrow = addDays(date, 1);
    const tomorrowMenu = await getCurrentMenu(tomorrow);
    const tomorrowSlots =
      tomorrowMenu?.slots.filter((slot) => slot.date === tomorrow) ?? [];

    const needsPrep = tomorrowSlots.filter(
      (slot) => slot.dish !== null && slot.dish.prepAheadHours !== null,
    );

    const duePrep = findDuePrepAheadReminders({
      wallClock,
      prepAheadAt: env.SCHEDULE_PREP_AHEAD_AT,
      date: tomorrow,
      recipients,
      mealTypesNeedingPrep: needsPrep.map((slot) => slot.mealType),
    });

    // One message per chat listing everything, rather than one per dish.
    const byChat = new Set(duePrep.map((entry) => entry.chatId));
    for (const chatId of byChat) {
      const entries = needsPrep.flatMap((slot) =>
        slot.dish === null || slot.dish.prepAheadHours === null
          ? []
          : [
              {
                mealType: slot.mealType,
                dishName: slot.dish.name,
                hours: slot.dish.prepAheadHours,
              },
            ],
      );

      try {
        await send(chatId, messages.prepAheadReminder(entries));
        prepAheadRemindersSent += 1;
      } catch (error) {
        console.error('Prep-ahead reminder failed:', error);
      }
    }
  }

  return {
    wallClock,
    date,
    mealRemindersSent,
    prepAheadRemindersSent,
    weeklyPlanGenerated,
    approvalNudgesSent,
    skipped,
  };
}

// --- In-process trigger ----------------------------------------------------

let task: ScheduledTask | null = null;

/**
 * Starts the every-minute in-process task when `CRON_MODE=in-process`.
 *
 * Every minute, because the tick itself decides what is due — the alternative is
 * duplicating the schedule in cron expressions as well as in code.
 */
export function startInProcessScheduler(): void {
  const env = getEnv();
  if (env.CRON_MODE !== 'in-process') return;
  if (task !== null) return;

  task = schedule(
    '* * * * *',
    () => {
      void runTick().catch((error: unknown) => {
        console.error('Scheduled tick failed:', error);
      });
    },
    { timezone: env.APP_TIMEZONE },
  );

  console.warn(`Scheduler started (${env.APP_TIMEZONE}).`);
}

export function stopInProcessScheduler(): void {
  void task?.stop();
  task = null;
}
