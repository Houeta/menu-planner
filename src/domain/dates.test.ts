import { describe, expect, it } from 'vitest';

import {
  MONDAY,
  SUNDAY,
  WEEK_LENGTH,
  addDays,
  diffInDays,
  isIsoDate,
  isWallClockTime,
  isWeekend,
  isoWeekday,
  startOfNextWeek,
  startOfWeek,
  toIsoDate,
  wallClockToMinutes,
  weekDates,
} from './dates';

/** 2026-08-10 is a Monday; the surrounding week anchors most assertions. */
const MONDAY_DATE = '2026-08-10';

describe('isIsoDate', () => {
  it('accepts a well-formed calendar date', () => {
    expect(isIsoDate('2026-08-10')).toBe(true);
    expect(isIsoDate('2026-02-28')).toBe(true);
    expect(isIsoDate('2028-02-29')).toBe(true);
  });

  it('rejects dates that do not exist', () => {
    expect(isIsoDate('2026-02-30')).toBe(false);
    expect(isIsoDate('2026-02-29')).toBe(false);
    expect(isIsoDate('2026-13-01')).toBe(false);
    expect(isIsoDate('2026-00-10')).toBe(false);
  });

  it('rejects anything not shaped like YYYY-MM-DD', () => {
    expect(isIsoDate('10.08.2026')).toBe(false);
    expect(isIsoDate('2026-8-10')).toBe(false);
    expect(isIsoDate('2026-08-10T00:00:00Z')).toBe(false);
    expect(isIsoDate(20260810)).toBe(false);
    expect(isIsoDate(null)).toBe(false);
  });
});

describe('toIsoDate', () => {
  it('formats UTC calendar fields', () => {
    expect(toIsoDate(new Date(Date.UTC(2026, 7, 10)))).toBe('2026-08-10');
  });

  it('pads single-digit months and days', () => {
    expect(toIsoDate(new Date(Date.UTC(2026, 0, 5)))).toBe('2026-01-05');
  });

  it('ignores the host timezone', () => {
    // 22:30 UTC is already the next day in Kyiv, but the UTC date is what counts
    // here — resolving "today" for a zone is lib/clock.ts's job.
    expect(toIsoDate(new Date('2026-08-10T22:30:00Z'))).toBe('2026-08-10');
  });
});

describe('addDays', () => {
  it('moves forward and backward', () => {
    expect(addDays(MONDAY_DATE, 1)).toBe('2026-08-11');
    expect(addDays(MONDAY_DATE, -1)).toBe('2026-08-09');
    expect(addDays(MONDAY_DATE, 0)).toBe(MONDAY_DATE);
  });

  it('crosses month and year boundaries', () => {
    expect(addDays('2026-08-31', 1)).toBe('2026-09-01');
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(addDays('2027-01-01', -1)).toBe('2026-12-31');
  });

  it('handles February in common and leap years', () => {
    expect(addDays('2026-02-28', 1)).toBe('2026-03-01');
    expect(addDays('2028-02-28', 1)).toBe('2028-02-29');
    expect(addDays('2028-02-29', 1)).toBe('2028-03-01');
  });

  it('is unaffected by the Kyiv summer-time switch', () => {
    // Clocks move on 2026-03-29; a calendar day is still a calendar day.
    expect(addDays('2026-03-28', 1)).toBe('2026-03-29');
    expect(addDays('2026-03-29', 1)).toBe('2026-03-30');
    expect(diffInDays('2026-03-28', '2026-03-30')).toBe(2);
  });

  it('rejects a malformed date', () => {
    expect(() => addDays('10.08.2026', 1)).toThrow(RangeError);
  });
});

describe('diffInDays', () => {
  it('counts whole days, signed', () => {
    expect(diffInDays(MONDAY_DATE, '2026-08-17')).toBe(7);
    expect(diffInDays('2026-08-17', MONDAY_DATE)).toBe(-7);
    expect(diffInDays(MONDAY_DATE, MONDAY_DATE)).toBe(0);
  });

  it('spans a year', () => {
    expect(diffInDays('2026-01-01', '2027-01-01')).toBe(365);
  });
});

describe('isoWeekday', () => {
  it('numbers Monday 1 through Sunday 7', () => {
    expect(isoWeekday(MONDAY_DATE)).toBe(MONDAY);
    expect(isoWeekday('2026-08-15')).toBe(6);
    expect(isoWeekday('2026-08-16')).toBe(SUNDAY);
  });
});

describe('startOfWeek', () => {
  it('is a fixed point on Monday', () => {
    expect(startOfWeek(MONDAY_DATE)).toBe(MONDAY_DATE);
  });

  it('walks back to Monday from any day of the week', () => {
    for (let offset = 0; offset < WEEK_LENGTH; offset += 1) {
      expect(startOfWeek(addDays(MONDAY_DATE, offset))).toBe(MONDAY_DATE);
    }
  });

  it('treats Sunday as the end of the week, not the start', () => {
    expect(startOfWeek('2026-08-16')).toBe(MONDAY_DATE);
    expect(startOfWeek('2026-08-17')).toBe('2026-08-17');
  });
});

describe('startOfNextWeek', () => {
  it('returns the following Monday', () => {
    expect(startOfNextWeek('2026-08-04')).toBe(MONDAY_DATE);
    expect(startOfNextWeek(MONDAY_DATE)).toBe('2026-08-17');
    expect(startOfNextWeek('2026-08-16')).toBe('2026-08-17');
  });
});

describe('weekDates', () => {
  it('returns seven consecutive days starting on the given Monday', () => {
    const dates = weekDates(MONDAY_DATE);

    expect(dates).toHaveLength(WEEK_LENGTH);
    expect(dates[0]).toBe(MONDAY_DATE);
    expect(dates[6]).toBe('2026-08-16');
    expect(dates).toEqual([
      '2026-08-10',
      '2026-08-11',
      '2026-08-12',
      '2026-08-13',
      '2026-08-14',
      '2026-08-15',
      '2026-08-16',
    ]);
  });
});

describe('isWeekend', () => {
  it('is true only for Saturday and Sunday', () => {
    expect(isWeekend('2026-08-14')).toBe(false);
    expect(isWeekend('2026-08-15')).toBe(true);
    expect(isWeekend('2026-08-16')).toBe(true);
    expect(isWeekend(MONDAY_DATE)).toBe(false);
  });
});

describe('wall-clock times', () => {
  it('validates HH:MM in 24-hour form', () => {
    expect(isWallClockTime('08:30')).toBe(true);
    expect(isWallClockTime('00:00')).toBe(true);
    expect(isWallClockTime('23:59')).toBe(true);
    expect(isWallClockTime('24:00')).toBe(false);
    expect(isWallClockTime('8:30')).toBe(false);
    expect(isWallClockTime('08:60')).toBe(false);
    expect(isWallClockTime(830)).toBe(false);
  });

  it('converts to minutes since midnight', () => {
    expect(wallClockToMinutes('00:00')).toBe(0);
    expect(wallClockToMinutes('08:30')).toBe(510);
    expect(wallClockToMinutes('21:00')).toBe(1260);
    expect(wallClockToMinutes('23:59')).toBe(1439);
  });

  it('rejects an invalid time', () => {
    expect(() => wallClockToMinutes('25:00')).toThrow(RangeError);
  });
});
