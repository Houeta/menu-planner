import type { IsoDate } from '@/domain/dates';
import { getEnv } from './env';

/**
 * Timezone-aware "now".
 *
 * `src/domain/dates.ts` does pure calendar arithmetic and never asks what day it
 * is — that needs both a clock and a zone, which is I/O. Reading the current
 * date lives here so the domain stays deterministic and testable.
 *
 * The zone matters: at 01:00 in Kyiv it is still the previous day in UTC, so a
 * naive `toISOString().slice(0, 10)` would plan the wrong week and fire
 * reminders a day early.
 */

/** `en-CA` is the locale whose numeric date format is exactly `YYYY-MM-DD`. */
function isoDateFormatter(timeZone: string): Intl.DateTimeFormat {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });
}

function wallClockFormatter(timeZone: string): Intl.DateTimeFormat {
  return new Intl.DateTimeFormat('en-GB', {
    timeZone,
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  });
}

/** Calendar date in `timeZone` at the given instant. */
export function dateInZone(instant: Date, timeZone: string): IsoDate {
  return isoDateFormatter(timeZone).format(instant);
}

/** Wall-clock 'HH:MM' in `timeZone` at the given instant. */
export function timeInZone(instant: Date, timeZone: string): string {
  return wallClockFormatter(timeZone).format(instant);
}

export function appTimeZone(): string {
  return getEnv().APP_TIMEZONE;
}

/** Today's date in the configured application timezone. */
export function today(instant: Date = new Date()): IsoDate {
  return dateInZone(instant, appTimeZone());
}

/** Current wall-clock 'HH:MM' in the configured application timezone. */
export function nowWallClock(instant: Date = new Date()): string {
  return timeInZone(instant, appTimeZone());
}

/** ISO-8601 UTC timestamp, the format every `created_at` column stores. */
export function timestamp(instant: Date = new Date()): string {
  return instant.toISOString();
}
