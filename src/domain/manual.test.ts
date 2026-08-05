import { describe, expect, it } from 'vitest';

import { weekDates } from './dates';
import { makeCatalogue } from './fixtures';
import { slotKey, type PlannedSlot } from './generator/types';
import {
  applyBento,
  bentoSourceKeyFor,
  emptyWeek,
  isBentoEditable,
  scoreSlotCandidates,
} from './manual';

/**
 * Manual assembly and bento mode.
 *
 * Bento is one rule — tonight's dinner is tomorrow's lunch — but it is a rule about
 * a WEEK, so the interesting cases are all at the edges: the last dinner has no
 * tomorrow, the first lunch has no yesterday, and clearing a dinner has to take its
 * lunch with it. Those are what these tests pin down.
 */

const WEEK_START = '2026-08-10'; // a Monday
const DATES = weekDates(WEEK_START);
const MONDAY = DATES[0]!;
const TUESDAY = DATES[1]!;
const SUNDAY = DATES[6]!;

const MEALS = ['breakfast', 'lunch', 'dinner'] as const;

function week(): readonly PlannedSlot[] {
  return emptyWeek(WEEK_START, MEALS, 2);
}

function withDish(
  slots: readonly PlannedSlot[],
  date: string,
  mealType: 'breakfast' | 'lunch' | 'dinner',
  dishId: number | null,
): readonly PlannedSlot[] {
  return slots.map((slot) =>
    slot.date === date && slot.mealType === mealType ? { ...slot, dishId } : slot,
  );
}

function at(
  slots: readonly PlannedSlot[],
  date: string,
  mealType: 'breakfast' | 'lunch' | 'dinner',
): PlannedSlot {
  const found = slots.find((slot) => slot.date === date && slot.mealType === mealType);
  if (found === undefined) throw new Error(`no slot ${date} ${mealType}`);
  return found;
}

describe('emptyWeek', () => {
  it('creates one slot per day per enabled meal', () => {
    expect(week()).toHaveLength(21);
  });

  it('honours which meals are enabled', () => {
    const twoMeals = emptyWeek(WEEK_START, ['lunch', 'dinner'], 2);
    expect(twoMeals).toHaveLength(14);
    expect(new Set(twoMeals.map((slot) => slot.mealType))).toEqual(
      new Set(['lunch', 'dinner']),
    );
  });

  it('starts with nothing chosen', () => {
    expect(week().every((slot) => slot.dishId === null)).toBe(true);
  });
});

describe('bentoSourceKeyFor', () => {
  it('points a lunch at the previous evening', () => {
    expect(bentoSourceKeyFor(TUESDAY, 'lunch', DATES)).toBe(slotKey(MONDAY, 'dinner'));
  });

  it('leaves the first lunch of the week with no source', () => {
    // Monday's lunch would come from Sunday's dinner, which belongs to last week's
    // menu. Deriving it from nothing would silently blank the slot, so it stays a
    // slot the person fills themselves.
    expect(bentoSourceKeyFor(MONDAY, 'lunch', DATES)).toBeNull();
  });

  it('has no opinion about other meals', () => {
    expect(bentoSourceKeyFor(TUESDAY, 'dinner', DATES)).toBeNull();
    expect(bentoSourceKeyFor(TUESDAY, 'breakfast', DATES)).toBeNull();
  });
});

describe('isBentoEditable', () => {
  it('locks every lunch that a dinner feeds', () => {
    expect(isBentoEditable(TUESDAY, 'lunch', DATES)).toBe(false);
    expect(isBentoEditable(SUNDAY, 'lunch', DATES)).toBe(false);
  });

  it('leaves the first lunch editable', () => {
    expect(isBentoEditable(MONDAY, 'lunch', DATES)).toBe(true);
  });

  it('leaves dinners and breakfasts editable', () => {
    expect(isBentoEditable(TUESDAY, 'dinner', DATES)).toBe(true);
    expect(isBentoEditable(TUESDAY, 'breakfast', DATES)).toBe(true);
  });
});

describe('applyBento', () => {
  it("copies a dinner into the next day's lunch as leftovers", () => {
    const chosen = withDish(week(), MONDAY, 'dinner', 42);
    const result = applyBento(chosen, DATES);

    const lunch = at(result, TUESDAY, 'lunch');
    expect(lunch.dishId).toBe(42);
    expect(lunch.coveredBySlotKey).toBe(slotKey(MONDAY, 'dinner'));
    expect(lunch.isLocked).toBe(true);
  });

  it('cooks a double portion at the source', () => {
    // The whole point of the mode: one cooking session, two meals.
    const result = applyBento(withDish(week(), MONDAY, 'dinner', 42), DATES);

    expect(at(result, MONDAY, 'dinner').servings).toBe(4);
    expect(at(result, MONDAY, 'dinner').coveredBySlotKey).toBeNull();
  });

  it('does not carry the last dinner of the week anywhere', () => {
    // Sunday's lunch belongs to next week's menu, which this week cannot write to.
    const result = applyBento(withDish(week(), SUNDAY, 'dinner', 7), DATES);

    expect(at(result, SUNDAY, 'dinner').servings).toBe(2);
    expect(result.filter((slot) => slot.coveredBySlotKey !== null)).toEqual([]);
  });

  it('clears the derived lunch when the dinner is cleared', () => {
    const chosen = applyBento(withDish(week(), MONDAY, 'dinner', 42), DATES);
    expect(at(chosen, TUESDAY, 'lunch').dishId).toBe(42);

    const cleared = applyBento(withDish(chosen, MONDAY, 'dinner', null), DATES);
    expect(at(cleared, TUESDAY, 'lunch').dishId).toBeNull();
    expect(at(cleared, TUESDAY, 'lunch').coveredBySlotKey).toBeNull();
  });

  it('follows the dinner when it changes', () => {
    const first = applyBento(withDish(week(), MONDAY, 'dinner', 42), DATES);
    const second = applyBento(withDish(first, MONDAY, 'dinner', 99), DATES);

    expect(at(second, TUESDAY, 'lunch').dishId).toBe(99);
  });

  it('never doubles the servings twice for the same dinner', () => {
    // Applied on every change in the UI, so it has to be idempotent or a Monday
    // dinner would end up cooking for sixteen.
    const once = applyBento(withDish(week(), MONDAY, 'dinner', 42), DATES);
    const twice = applyBento(once, DATES);
    const thrice = applyBento(twice, DATES);

    expect(at(thrice, MONDAY, 'dinner').servings).toBe(4);
    expect(thrice).toEqual(once);
  });

  it('leaves the first lunch alone', () => {
    const chosen = withDish(week(), MONDAY, 'lunch', 5);
    const result = applyBento(chosen, DATES);

    expect(at(result, MONDAY, 'lunch').dishId).toBe(5);
    expect(at(result, MONDAY, 'lunch').coveredBySlotKey).toBeNull();
    expect(at(result, MONDAY, 'lunch').isLocked).toBe(false);
  });

  it('chains across the whole week', () => {
    let slots = week();
    for (const [index, date] of DATES.entries()) {
      slots = withDish(slots, date, 'dinner', 100 + index);
    }
    const result = applyBento(slots, DATES);

    // Every lunch after the first mirrors the previous evening.
    for (let index = 1; index < DATES.length; index += 1) {
      expect(at(result, DATES[index]!, 'lunch').dishId).toBe(100 + index - 1);
    }
    expect(at(result, MONDAY, 'lunch').dishId).toBeNull();
  });
});

describe('scoreSlotCandidates', () => {
  const { dishes } = makeCatalogue(11);

  const baseInput = {
    dishes,
    ratings: [],
    lastUsedByDishId: new Map<number, string>(),
    date: TUESDAY,
    mealType: 'dinner' as const,
    weekdayMaxCookMin: 40,
    minDaysBetweenRepeats: 7,
  };

  it('offers only dishes served at that meal type', () => {
    const candidates = scoreSlotCandidates({ ...baseInput, slots: week() });

    expect(candidates.length).toBeGreaterThan(0);
    expect(
      candidates.every((candidate) =>
        dishes.find((dish) => dish.id === candidate.dishId)?.mealTypes.includes('dinner'),
      ),
    ).toBe(true);
  });

  it('never offers an archived dish', () => {
    const candidates = scoreSlotCandidates({ ...baseInput, slots: week() });
    const archivedIds = new Set(
      dishes.filter((dish) => dish.isArchived).map((dish) => dish.id),
    );

    expect(candidates.some((candidate) => archivedIds.has(candidate.dishId))).toBe(false);
  });

  it('ranks best first', () => {
    const scores = scoreSlotCandidates({ ...baseInput, slots: week() }).map(
      (candidate) => candidate.score.total,
    );

    expect([...scores].sort((a, b) => b - a)).toEqual(scores);
  });

  it('rewards a dish that shares ingredients with the rest of the week', () => {
    // This is the help item 7 asks for: after choosing one dish, the dishes that
    // reuse its ingredients must visibly rise.
    const anchor = dishes.find(
      (dish) => !dish.isArchived && dish.mealTypes.includes('dinner'),
    )!;
    const sharesWithAnchor = dishes.find(
      (dish) =>
        dish.id !== anchor.id &&
        !dish.isArchived &&
        dish.mealTypes.includes('dinner') &&
        dish.ingredients.some((line) =>
          anchor.ingredients.some((other) => other.ingredientId === line.ingredientId),
        ),
    );
    expect(sharesWithAnchor, 'fixture must contain an overlapping dish').toBeDefined();

    const before = scoreSlotCandidates({ ...baseInput, slots: week() }).find(
      (candidate) => candidate.dishId === sharesWithAnchor!.id,
    );
    const after = scoreSlotCandidates({
      ...baseInput,
      slots: withDish(week(), MONDAY, 'dinner', anchor.id),
    }).find((candidate) => candidate.dishId === sharesWithAnchor!.id);

    expect(after!.score.overlap).toBeGreaterThan(before!.score.overlap);
  });

  it('flags a dish that breaks repeat spacing instead of hiding it', () => {
    // Manual mode is deliberate: the person may want the same dish twice, so the
    // rule is reported rather than enforced. Hiding it would look like a bug.
    const anchor = dishes.find(
      (dish) => !dish.isArchived && dish.mealTypes.includes('dinner'),
    )!;

    const candidates = scoreSlotCandidates({
      ...baseInput,
      slots: withDish(week(), MONDAY, 'dinner', anchor.id),
    });

    const same = candidates.find((candidate) => candidate.dishId === anchor.id);
    expect(same).toBeDefined();
    expect(same!.warnings).toContain('repeats_too_soon');
  });

  it('flags a dish that takes longer than a weekday allows', () => {
    const candidates = scoreSlotCandidates({
      ...baseInput,
      slots: week(),
      weekdayMaxCookMin: 10,
    });

    const slow = candidates.filter((candidate) =>
      candidate.warnings.includes('slow_to_cook'),
    );
    expect(slow.length).toBeGreaterThan(0);
    expect(
      slow.every(
        (candidate) =>
          (dishes.find((dish) => dish.id === candidate.dishId)?.cookTimeMin ?? 0) > 10,
      ),
    ).toBe(true);
  });

  it('reports calories per serving, and marks the ones it cannot compute', () => {
    const candidates = scoreSlotCandidates({ ...baseInput, slots: week() });

    for (const candidate of candidates) {
      // Never zero for an unknown value — that is the substitution SPEC §3 forbids.
      if (candidate.kcalPerServing === null) {
        expect(candidate.warnings).toContain('unknown_kcal');
      } else {
        expect(candidate.kcalPerServing).toBeGreaterThan(0);
      }
    }
  });
});
