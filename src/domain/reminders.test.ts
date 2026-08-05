import { describe, expect, it } from 'vitest';

import {
  findDueMealReminders,
  findDuePrepAheadReminders,
  isApprovalNudgeDue,
  isWeeklyPlanDue,
  notifyTimeFor,
  nudgeWeekday,
  type ReminderRecipient,
} from './reminders';

/**
 * These functions decide when a message goes out, which makes them the place a
 * timezone bug would live. They are deliberately string comparisons over a wall clock
 * the caller already converted, so the tests are about matching rules rather than
 * about arithmetic.
 */

const SUNDAY = '2026-08-09';
const MONDAY = '2026-08-10';
const WEDNESDAY = '2026-08-05';

function recipient(overrides: Partial<ReminderRecipient> = {}): ReminderRecipient {
  return {
    userId: 1,
    chatId: 'chat-1',
    notifyBreakfast: '08:30',
    notifyLunch: '13:00',
    notifyDinner: '19:00',
    ...overrides,
  };
}

describe('notifyTimeFor', () => {
  it('maps each meal to its own column', () => {
    const person = recipient();
    expect(notifyTimeFor(person, 'breakfast')).toBe('08:30');
    expect(notifyTimeFor(person, 'lunch')).toBe('13:00');
    expect(notifyTimeFor(person, 'dinner')).toBe('19:00');
  });

  it('returns null for a disabled reminder', () => {
    expect(notifyTimeFor(recipient({ notifyLunch: null }), 'lunch')).toBeNull();
  });
});

describe('findDueMealReminders', () => {
  const plannedMealTypes = ['breakfast', 'lunch', 'dinner'] as const;

  it('fires on an exact minute match', () => {
    const due = findDueMealReminders({
      wallClock: '08:30',
      date: WEDNESDAY,
      recipients: [recipient()],
      plannedMealTypes,
    });

    expect(due).toEqual([
      { kind: 'meal', userId: 1, chatId: 'chat-1', mealType: 'breakfast', date: WEDNESDAY },
    ]);
  });

  it('does not fire a minute early or late', () => {
    for (const wallClock of ['08:29', '08:31']) {
      expect(
        findDueMealReminders({
          wallClock,
          date: WEDNESDAY,
          recipients: [recipient()],
          plannedMealTypes,
        }),
      ).toEqual([]);
    }
  });

  it('skips a meal that is not planned that day', () => {
    const due = findDueMealReminders({
      wallClock: '13:00',
      date: WEDNESDAY,
      recipients: [recipient()],
      plannedMealTypes: ['breakfast', 'dinner'],
    });

    expect(due).toEqual([]);
  });

  it('skips a disabled reminder', () => {
    const due = findDueMealReminders({
      wallClock: '13:00',
      date: WEDNESDAY,
      recipients: [recipient({ notifyLunch: null })],
      plannedMealTypes,
    });

    expect(due).toEqual([]);
  });

  it('handles two people with different times', () => {
    const recipients = [
      recipient({ userId: 1, chatId: 'chat-1', notifyBreakfast: '07:00' }),
      recipient({ userId: 2, chatId: 'chat-2', notifyBreakfast: '09:15' }),
    ];

    const early = findDueMealReminders({
      wallClock: '07:00',
      date: WEDNESDAY,
      recipients,
      plannedMealTypes,
    });
    expect(early.map((entry) => entry.userId)).toEqual([1]);

    const late = findDueMealReminders({
      wallClock: '09:15',
      date: WEDNESDAY,
      recipients,
      plannedMealTypes,
    });
    expect(late.map((entry) => entry.userId)).toEqual([2]);
  });

  it('sends to both people when their times coincide', () => {
    const due = findDueMealReminders({
      wallClock: '19:00',
      date: WEDNESDAY,
      recipients: [
        recipient({ userId: 1, chatId: 'chat-1' }),
        recipient({ userId: 2, chatId: 'chat-2' }),
      ],
      plannedMealTypes,
    });

    expect(due.map((entry) => entry.chatId).sort()).toEqual(['chat-1', 'chat-2']);
  });

  it('can fire two meals at once if they share a time', () => {
    const due = findDueMealReminders({
      wallClock: '12:00',
      date: WEDNESDAY,
      recipients: [recipient({ notifyBreakfast: '12:00', notifyLunch: '12:00' })],
      plannedMealTypes,
    });

    expect(due.map((entry) => entry.mealType)).toEqual(['breakfast', 'lunch']);
  });

  it('returns nothing when nobody is bound', () => {
    expect(
      findDueMealReminders({
        wallClock: '08:30',
        date: WEDNESDAY,
        recipients: [],
        plannedMealTypes,
      }),
    ).toEqual([]);
  });

  /**
   * The daylight-saving guarantee, stated as a test: the same wall clock produces the
   * same result on both sides of a transition, because no offset participates.
   * 2026-03-29 is the day Kyiv moves to summer time.
   */
  it('is unaffected by a daylight-saving transition', () => {
    const before = findDueMealReminders({
      wallClock: '08:30',
      date: '2026-03-28',
      recipients: [recipient()],
      plannedMealTypes,
    });
    const during = findDueMealReminders({
      wallClock: '08:30',
      date: '2026-03-29',
      recipients: [recipient()],
      plannedMealTypes,
    });

    expect(before).toHaveLength(1);
    expect(during).toHaveLength(1);
    expect(during[0]?.mealType).toBe('breakfast');
  });
});

describe('findDuePrepAheadReminders', () => {
  it('fires at the configured time for every bound chat', () => {
    const due = findDuePrepAheadReminders({
      wallClock: '21:00',
      prepAheadAt: '21:00',
      date: MONDAY,
      recipients: [
        recipient({ userId: 1, chatId: 'chat-1' }),
        recipient({ userId: 2, chatId: 'chat-2' }),
      ],
      mealTypesNeedingPrep: ['lunch'],
    });

    expect(due).toHaveLength(2);
    expect(due[0]).toEqual({
      kind: 'prep_ahead',
      userId: 1,
      chatId: 'chat-1',
      date: MONDAY,
      mealType: 'lunch',
    });
  });

  it('stays silent at any other time', () => {
    expect(
      findDuePrepAheadReminders({
        wallClock: '20:59',
        prepAheadAt: '21:00',
        date: MONDAY,
        recipients: [recipient()],
        mealTypesNeedingPrep: ['lunch'],
      }),
    ).toEqual([]);
  });

  it('stays silent when nothing needs preparing', () => {
    expect(
      findDuePrepAheadReminders({
        wallClock: '21:00',
        prepAheadAt: '21:00',
        date: MONDAY,
        recipients: [recipient()],
        mealTypesNeedingPrep: [],
      }),
    ).toEqual([]);
  });

  it('ignores per-user meal times — this one is about the kitchen', () => {
    const due = findDuePrepAheadReminders({
      wallClock: '21:00',
      prepAheadAt: '21:00',
      date: MONDAY,
      recipients: [recipient({ notifyBreakfast: null, notifyLunch: null, notifyDinner: null })],
      mealTypesNeedingPrep: ['dinner'],
    });

    expect(due).toHaveLength(1);
  });
});

describe('isWeeklyPlanDue', () => {
  it('fires on the configured weekday and time', () => {
    // 2026-08-09 is a Sunday.
    expect(isWeeklyPlanDue({ wallClock: '18:00', date: SUNDAY, at: '18:00', weekday: 7 })).toBe(
      true,
    );
  });

  it('does not fire on the wrong day', () => {
    expect(isWeeklyPlanDue({ wallClock: '18:00', date: MONDAY, at: '18:00', weekday: 7 })).toBe(
      false,
    );
  });

  it('does not fire at the wrong time', () => {
    expect(isWeeklyPlanDue({ wallClock: '17:59', date: SUNDAY, at: '18:00', weekday: 7 })).toBe(
      false,
    );
  });

  it('honours a different configured weekday', () => {
    expect(isWeeklyPlanDue({ wallClock: '10:00', date: MONDAY, at: '10:00', weekday: 1 })).toBe(
      true,
    );
  });
});

describe('approval nudge', () => {
  it('is the day after the plan', () => {
    expect(nudgeWeekday(7)).toBe(1);
    expect(nudgeWeekday(1)).toBe(2);
    expect(nudgeWeekday(6)).toBe(7);
  });

  it('fires on Monday when the plan is Sunday', () => {
    expect(
      isApprovalNudgeDue({ wallClock: '18:00', date: MONDAY, at: '18:00', weekday: 7 }),
    ).toBe(true);
  });

  it('does not fire on the planning day itself', () => {
    expect(
      isApprovalNudgeDue({ wallClock: '18:00', date: SUNDAY, at: '18:00', weekday: 7 }),
    ).toBe(false);
  });

  it('does not fire two days later', () => {
    // 2026-08-11 is a Tuesday.
    expect(
      isApprovalNudgeDue({ wallClock: '18:00', date: '2026-08-11', at: '18:00', weekday: 7 }),
    ).toBe(false);
  });

  it('never collides with the plan trigger', () => {
    const window = { wallClock: '18:00', at: '18:00', weekday: 7 };
    for (const date of [SUNDAY, MONDAY, '2026-08-11']) {
      const both =
        isWeeklyPlanDue({ ...window, date }) && isApprovalNudgeDue({ ...window, date });
      expect(both, `${date} triggered both`).toBe(false);
    }
  });
});
