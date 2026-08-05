import { describe, expect, it } from 'vitest';

import {
  householdKcalBand,
  isPersonWithinOwnBand,
  personBandOf,
  splitDayKcal,
  type PersonKcalBand,
} from './kcal-targets';

/**
 * Two people eating from the same pots do not share one calorie target, and this
 * is where that fact is resolved. The numbers in these tests are the real ones
 * the household runs on — 1200 and 1800–2000 — because those are the values whose
 * arithmetic has to come out right on screen.
 */

const bohdan: PersonKcalBand = { id: 1, name: 'Богдан', min: 1800, max: 2000 };
const maria: PersonKcalBand = { id: 2, name: 'Марія', min: 1200, max: 1200 };

describe('householdKcalBand', () => {
  it('sums every band, because everyone eats from the same pots', () => {
    expect(householdKcalBand([bohdan, maria])).toEqual({ min: 3000, max: 3200 });
  });

  it('handles a zero-width band', () => {
    expect(householdKcalBand([maria])).toEqual({ min: 1200, max: 1200 });
  });

  it('returns null when nobody has set a band', () => {
    // The caller must fall back to its own default rather than plan against 0.
    expect(householdKcalBand([])).toBeNull();
  });

  it('ignores people who have not set a band yet', () => {
    const unset: PersonKcalBand = { id: 3, name: 'Гість', min: null, max: null };
    expect(householdKcalBand([bohdan, unset])).toEqual({ min: 1800, max: 2000 });
  });

  it('treats a half-filled band as a point target', () => {
    // Someone who typed only a minimum meant "about this much" — inventing an
    // open upper bound would leave the day effectively unbounded.
    const halfFilled: PersonKcalBand = { id: 4, name: 'Пів', min: 1500, max: null };
    expect(householdKcalBand([halfFilled])).toEqual({ min: 1500, max: 1500 });
  });
});

describe('splitDayKcal', () => {
  it('splits a day proportionally to each band midpoint', () => {
    // Midpoints 1900 and 1200 sum to 3100, so a 3100 kcal day lands each person
    // exactly on their own target. That is the property that makes the split
    // meaningful rather than decorative.
    const split = splitDayKcal(3100, [bohdan, maria]);

    expect(split).toHaveLength(2);
    expect(split[0]?.name).toBe('Богдан');
    expect(split[0]?.kcal).toBeCloseTo(1900, 6);
    expect(split[1]?.name).toBe('Марія');
    expect(split[1]?.kcal).toBeCloseTo(1200, 6);
  });

  it('conserves the total it was given', () => {
    // Whatever the proportions, the shares must add back up to the food cooked —
    // a split that loses or invents calories would make the per-person line lie.
    const split = splitDayKcal(2748, [bohdan, maria]);
    const sum = split.reduce((total, person) => total + person.kcal, 0);

    expect(sum).toBeCloseTo(2748, 6);
  });

  it('scales both shares when the day runs under target', () => {
    const split = splitDayKcal(1550, [bohdan, maria]);

    // Half the intended food means half of each person's intended share.
    expect(split[0]?.kcal).toBeCloseTo(950, 6);
    expect(split[1]?.kcal).toBeCloseTo(600, 6);
  });

  it('falls back to an equal split when nobody has a band', () => {
    const anon: readonly PersonKcalBand[] = [
      { id: 1, name: 'A', min: null, max: null },
      { id: 2, name: 'B', min: null, max: null },
    ];

    const split = splitDayKcal(2000, anon);
    expect(split[0]?.kcal).toBeCloseTo(1000, 6);
    expect(split[1]?.kcal).toBeCloseTo(1000, 6);
  });

  it('returns nothing for nobody', () => {
    expect(splitDayKcal(2000, [])).toEqual([]);
  });

  it('gives a lone person the whole day', () => {
    expect(splitDayKcal(1200, [maria])[0]?.kcal).toBeCloseTo(1200, 6);
  });
});

describe('personBandOf', () => {
  it('maps a user onto their band', () => {
    expect(
      personBandOf({ id: 7, name: 'Приклад', dailyKcalMin: 1800, dailyKcalMax: 2000 }),
    ).toEqual({ id: 7, name: 'Приклад', min: 1800, max: 2000 });
  });

  it('carries an unset band through as unset', () => {
    // Not zero: a person who has set no target must stay distinguishable from one
    // who eats nothing, or the household sum would silently shrink.
    expect(
      personBandOf({ id: 8, name: 'Без норми', dailyKcalMin: null, dailyKcalMax: null }),
    ).toEqual({ id: 8, name: 'Без норми', min: null, max: null });
  });
});

describe('isPersonWithinOwnBand', () => {
  it('accepts a share inside the band', () => {
    expect(isPersonWithinOwnBand(1900, bohdan)).toBe(true);
    expect(isPersonWithinOwnBand(1800, bohdan)).toBe(true);
    expect(isPersonWithinOwnBand(2000, bohdan)).toBe(true);
  });

  it('rejects a share outside it', () => {
    expect(isPersonWithinOwnBand(1799, bohdan)).toBe(false);
    expect(isPersonWithinOwnBand(2001, bohdan)).toBe(false);
  });

  it('accepts anything when the person has set no band', () => {
    // No target is not a failed target: there is nothing to warn about.
    expect(isPersonWithinOwnBand(9999, { id: 5, name: 'X', min: null, max: null })).toBe(true);
  });
});
