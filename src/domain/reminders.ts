import { MONDAY, SUNDAY, isoWeekday, type IsoDate } from './dates';
import { MEAL_TYPES, type MealType } from './types';

/**
 * Scheduling decisions (SPEC §9).
 *
 * Pure on purpose. Every function here compares `'HH:MM'` STRINGS that the caller has
 * already converted to the application timezone — none of them constructs a `Date` or
 * does any arithmetic on one.
 *
 * That is what makes daylight saving correct by construction. On the last Sunday in
 * March the Kyiv clock jumps from 03:00 to 04:00; a reminder set for 08:30 still fires
 * when the wall clock reads 08:30, because there is no offset in the calculation to
 * get wrong. Converting an instant into a zoned wall clock is `src/lib/clock.ts`'s
 * job, and it uses `Intl`, which knows the transition dates.
 */

/** 'HH:MM' in the application timezone. */
export type WallClock = string;

/** A user who can receive messages: only bound chats are reachable. */
export type ReminderRecipient = {
  readonly userId: number;
  readonly chatId: string;
  readonly notifyBreakfast: string | null;
  readonly notifyLunch: string | null;
  readonly notifyDinner: string | null;
};

export type MealReminder = {
  readonly kind: 'meal';
  readonly userId: number;
  readonly chatId: string;
  readonly mealType: MealType;
  readonly date: IsoDate;
};

export type PrepAheadReminder = {
  readonly kind: 'prep_ahead';
  readonly userId: number;
  readonly chatId: string;
  /** The day the dish is eaten — tomorrow, relative to the tick. */
  readonly date: IsoDate;
  readonly mealType: MealType;
};

/** The per-user notification time for one meal, or `null` when disabled. */
export function notifyTimeFor(
  recipient: ReminderRecipient,
  mealType: MealType,
): string | null {
  switch (mealType) {
    case 'breakfast':
      return recipient.notifyBreakfast;
    case 'lunch':
      return recipient.notifyLunch;
    case 'dinner':
      return recipient.notifyDinner;
  }
}

export type MealReminderInput = {
  readonly wallClock: WallClock;
  readonly date: IsoDate;
  readonly recipients: readonly ReminderRecipient[];
  /** Meals actually planned for `date`; a reminder for an empty slot is noise. */
  readonly plannedMealTypes: readonly MealType[];
};

/**
 * Meal reminders due right now.
 *
 * Matching is exact to the minute, which assumes the tick runs every minute. A
 * tolerance window would risk sending twice; an exact match risks missing a minute if
 * the tick is late. Missing is the better failure for a dinner reminder.
 */
export function findDueMealReminders(input: MealReminderInput): readonly MealReminder[] {
  const planned = new Set(input.plannedMealTypes);

  return input.recipients.flatMap((recipient) =>
    MEAL_TYPES.filter(
      (mealType) =>
        planned.has(mealType) && notifyTimeFor(recipient, mealType) === input.wallClock,
    ).map((mealType) => ({
      kind: 'meal' as const,
      userId: recipient.userId,
      chatId: recipient.chatId,
      mealType,
      date: input.date,
    })),
  );
}

export type PrepAheadInput = {
  readonly wallClock: WallClock;
  /** Configured time for the evening-before reminder. */
  readonly prepAheadAt: WallClock;
  /** Tomorrow's date, relative to the tick. */
  readonly date: IsoDate;
  readonly recipients: readonly ReminderRecipient[];
  /** Tomorrow's meals whose dish declares `prep_ahead_hours`. */
  readonly mealTypesNeedingPrep: readonly MealType[];
};

/**
 * The evening-before "soak it now" reminder.
 *
 * SPEC §9 singles this out as the detail that breaks a plan more often than anything
 * else: nobody discovers the chickpeas needed twelve hours at the moment of cooking.
 * It goes to every bound chat at one configured time, not per-user, because it is
 * about the kitchen rather than about a meal someone is about to eat.
 */
export function findDuePrepAheadReminders(
  input: PrepAheadInput,
): readonly PrepAheadReminder[] {
  if (input.wallClock !== input.prepAheadAt) return [];
  if (input.mealTypesNeedingPrep.length === 0) return [];

  return input.recipients.flatMap((recipient) =>
    input.mealTypesNeedingPrep.map((mealType) => ({
      kind: 'prep_ahead' as const,
      userId: recipient.userId,
      chatId: recipient.chatId,
      date: input.date,
      mealType,
    })),
  );
}

export type ScheduleWindow = {
  readonly wallClock: WallClock;
  readonly date: IsoDate;
  /** Configured time of day. */
  readonly at: WallClock;
  /** ISO weekday, Monday 1 … Sunday 7. */
  readonly weekday: number;
};

/** Whether this tick is the weekly planning moment (Sunday 18:00 by default). */
export function isWeeklyPlanDue(window: ScheduleWindow): boolean {
  return window.wallClock === window.at && isoWeekday(window.date) === window.weekday;
}

/** The day after the plan; Sunday wraps to Monday. */
export function nudgeWeekday(planWeekday: number): number {
  return planWeekday === SUNDAY ? MONDAY : planWeekday + 1;
}

/**
 * Whether this tick is the one-off approval nudge.
 *
 * SPEC §9 asks for a single reminder if both confirmations have not arrived within
 * 24 hours. Expressed as "the day after the plan, at the same time" rather than as a
 * stored `nudged_at` flag — same effect, one rule, and no extra column that can drift
 * out of sync with reality.
 *
 * The caller still has to check that the menu is in fact still `draft`.
 */
export function isApprovalNudgeDue(window: ScheduleWindow): boolean {
  return (
    window.wallClock === window.at &&
    isoWeekday(window.date) === nudgeWeekday(window.weekday)
  );
}
