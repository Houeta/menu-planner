/**
 * Per-person calorie targets, and how a shared day divides between them.
 *
 * The household cooks once and eats together, so the generator can only be given
 * ONE number per day: the total energy of the food on the table. But the people at
 * that table do not have the same target — 1200 and 1800–2000 is an ordinary pair —
 * and a single household figure hides whose day is off when a day runs short.
 *
 * So the two directions are separated here:
 *
 * - `householdKcalBand` goes up: individual bands → the day budget to plan against.
 * - `splitDayKcal` goes back down: a planned day → what each person's share is.
 *
 * The split is proportional to each person's band midpoint, which gives the
 * property that makes it worth showing at all: when a day hits the sum of the
 * midpoints, every person lands exactly on their own target.
 */

import type { User } from './types';

/** One person's own daily band. `null` means they have not set one. */
export type PersonKcalBand = {
  readonly id: number;
  readonly name: string;
  readonly min: number | null;
  readonly max: number | null;
};

/**
 * Reads a user's own band.
 *
 * One explicit mapping so the storage-shaped `dailyKcalMin`/`dailyKcalMax` names
 * stop at this boundary instead of spreading through every component that renders
 * a calorie figure.
 */
export function personBandOf(
  user: Pick<User, 'id' | 'name' | 'dailyKcalMin' | 'dailyKcalMax'>,
): PersonKcalBand {
  return {
    id: user.id,
    name: user.name,
    min: user.dailyKcalMin,
    max: user.dailyKcalMax,
  };
}

/** A closed calorie range. */
export type KcalBand = {
  readonly min: number;
  readonly max: number;
};

/** What one person eats out of a planned day. */
export type PersonDayShare = {
  readonly id: number;
  readonly name: string;
  readonly kcal: number;
};

/**
 * Resolves a partially-filled band to a closed one.
 *
 * Someone who typed only one of the two numbers meant "about this much". Treating
 * the missing side as unbounded would leave the day with no ceiling — the opposite
 * of what entering a target is for.
 */
function closeBand(person: PersonKcalBand): KcalBand | null {
  const { min, max } = person;
  if (min === null && max === null) return null;
  if (min === null) return { min: max as number, max: max as number };
  if (max === null) return { min, max: min };
  return { min, max };
}

/** Midpoint of a person's band, or `null` when they have not set one. */
function midpoint(person: PersonKcalBand): number | null {
  const band = closeBand(person);
  return band === null ? null : (band.min + band.max) / 2;
}

/**
 * The day budget for the whole household: everyone's bands added together.
 *
 * Returns `null` when nobody has set a target, so the caller falls back to its own
 * default instead of planning a zero-calorie week.
 */
export function householdKcalBand(people: readonly PersonKcalBand[]): KcalBand | null {
  const bands = people.map(closeBand).filter((band): band is KcalBand => band !== null);
  if (bands.length === 0) return null;

  return bands.reduce(
    (total, band) => ({ min: total.min + band.min, max: total.max + band.max }),
    { min: 0, max: 0 },
  );
}

/**
 * Divides a day's calories between the people eating it.
 *
 * Proportional to band midpoints, so the shares always add back up to the food
 * actually cooked — checking each share against its own target independently would
 * silently invent or lose calories.
 *
 * Someone with no target is given the average of the known targets, which is the
 * only defensible assumption about a person who has not said what they eat.
 */
export function splitDayKcal(
  dayKcal: number,
  people: readonly PersonKcalBand[],
): readonly PersonDayShare[] {
  if (people.length === 0) return [];

  const weights = people.map((person) => midpoint(person));
  const known = weights.filter((weight): weight is number => weight !== null);

  // With no targets at all there is nothing to be proportional to; split evenly.
  const fallback =
    known.length === 0 ? 1 : known.reduce((sum, weight) => sum + weight, 0) / known.length;
  const resolved = weights.map((weight) => weight ?? fallback);
  const totalWeight = resolved.reduce((sum, weight) => sum + weight, 0);

  return people.map((person, index) => ({
    id: person.id,
    name: person.name,
    kcal: totalWeight === 0 ? 0 : (dayKcal * resolved[index]!) / totalWeight,
  }));
}

/**
 * Whether a person's share sits inside their own band.
 *
 * `true` for someone with no target: not having one is not a failure to meet one,
 * and warning about it would train people to ignore warnings that matter.
 */
export function isPersonWithinOwnBand(kcal: number, person: PersonKcalBand): boolean {
  const band = closeBand(person);
  if (band === null) return true;
  return kcal >= band.min && kcal <= band.max;
}
