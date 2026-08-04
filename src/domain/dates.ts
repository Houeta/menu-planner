/**
 * Calendar arithmetic on 'YYYY-MM-DD' strings.
 *
 * All maths runs in UTC so results never shift with the host timezone. Deciding
 * what "today" is *does* need a timezone and a clock, which is I/O — that lives
 * in `src/lib/clock.ts`. The domain only ever receives a date it is told.
 */

export const WEEK_LENGTH = 7;

/** ISO weekday numbers: Monday is 1, Sunday is 7. */
export const MONDAY = 1;
export const SUNDAY = 7;

const ISO_DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const MS_PER_DAY = 86_400_000;

/** A calendar date with no time and no zone, formatted 'YYYY-MM-DD'. */
export type IsoDate = string;

export function isIsoDate(value: unknown): value is IsoDate {
  if (typeof value !== 'string' || !ISO_DATE_PATTERN.test(value)) return false;
  // Rejects impossible dates such as '2026-02-30', which the regex allows.
  return toIsoDate(toUtcDate(value)) === value;
}

function assertIsoDate(value: string): void {
  if (!ISO_DATE_PATTERN.test(value)) {
    throw new RangeError(`Expected a 'YYYY-MM-DD' date, received '${value}'`);
  }
}

function toUtcDate(date: IsoDate): Date {
  assertIsoDate(date);
  const year = Number(date.slice(0, 4));
  const month = Number(date.slice(5, 7));
  const day = Number(date.slice(8, 10));
  return new Date(Date.UTC(year, month - 1, day));
}

/** Formats a `Date`'s UTC calendar fields as 'YYYY-MM-DD'. */
export function toIsoDate(date: Date): IsoDate {
  const year = String(date.getUTCFullYear()).padStart(4, '0');
  const month = String(date.getUTCMonth() + 1).padStart(2, '0');
  const day = String(date.getUTCDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function addDays(date: IsoDate, days: number): IsoDate {
  return toIsoDate(new Date(toUtcDate(date).getTime() + days * MS_PER_DAY));
}

/** Whole days from `from` to `to`; negative when `to` is earlier. */
export function diffInDays(from: IsoDate, to: IsoDate): number {
  return Math.round((toUtcDate(to).getTime() - toUtcDate(from).getTime()) / MS_PER_DAY);
}

/** ISO weekday: Monday 1 … Sunday 7. */
export function isoWeekday(date: IsoDate): number {
  const day = toUtcDate(date).getUTCDay();
  return day === 0 ? SUNDAY : day;
}

/** The Monday of the week containing `date`. */
export function startOfWeek(date: IsoDate): IsoDate {
  return addDays(date, -(isoWeekday(date) - MONDAY));
}

/** Monday of the week after the one containing `date`. */
export function startOfNextWeek(date: IsoDate): IsoDate {
  return addDays(startOfWeek(date), WEEK_LENGTH);
}

/** The seven dates of a week, Monday first. */
export function weekDates(weekStart: IsoDate): readonly IsoDate[] {
  return Array.from({ length: WEEK_LENGTH }, (_, offset) => addDays(weekStart, offset));
}

/** Saturday and Sunday get a longer cook-time allowance than weekdays (SPEC §5). */
export function isWeekend(date: IsoDate): boolean {
  const weekday = isoWeekday(date);
  return weekday === 6 || weekday === SUNDAY;
}

const TIME_PATTERN = /^([01]\d|2[0-3]):([0-5]\d)$/;

/** Validates an 'HH:MM' wall-clock time as stored on `users.notify_*`. */
export function isWallClockTime(value: unknown): value is string {
  return typeof value === 'string' && TIME_PATTERN.test(value);
}

/** Minutes since midnight, for ordering reminders. */
export function wallClockToMinutes(time: string): number {
  const match = TIME_PATTERN.exec(time);
  if (match === null) {
    throw new RangeError(`Expected an 'HH:MM' time, received '${time}'`);
  }
  return Number(match[1]) * 60 + Number(match[2]);
}
