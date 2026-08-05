/**
 * Seeded pseudo-randomness for the generator.
 *
 * The generator must be reproducible: SPEC §12 requires that a fixed seed always
 * yields the same menu, which is also what makes the property tests meaningful.
 * `Math.random` therefore never appears in `src/domain/` — a seed is always
 * supplied by the caller.
 */

/** Returns a float in [0, 1). */
export type Rng = () => number;

const MULBERRY_INCREMENT = 0x6d2b79f5;
const UINT32_RANGE = 4_294_967_296;

/**
 * mulberry32: 32 bits of state, good distribution, four lines long. More than
 * enough for picking dishes, and trivially portable if the domain is ever moved
 * to another language.
 */
export function createRng(seed: number): Rng {
  let state = Math.trunc(seed) >>> 0;

  return () => {
    state = (state + MULBERRY_INCREMENT) >>> 0;
    let value = state;
    value = Math.imul(value ^ (value >>> 15), value | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / UINT32_RANGE;
  };
}

/** Integer in [0, maxExclusive). */
export function randomInt(rng: Rng, maxExclusive: number): number {
  if (maxExclusive <= 0) return 0;
  return Math.floor(rng() * maxExclusive);
}

/**
 * Share of the weight range guaranteed to the lowest-scored candidate.
 *
 * Without a floor, shifting scores so the minimum lands on exactly zero makes
 * the worst candidate unreachable, which collapses variety precisely when the
 * catalogue is thin and every option scores badly.
 */
const MIN_WEIGHT_SHARE = 0.05;

/**
 * Picks one item with probability proportional to its weight.
 *
 * Dish scores legitimately go negative (a slow dish dragging a perishable
 * ingredient along), so weights are translated into a positive range rather than
 * clipped: clipping would make every negative-scored candidate equally
 * impossible and throw away the ordering between them.
 */
export function weightedPick<T>(
  rng: Rng,
  items: readonly T[],
  weightOf: (item: T) => number,
): T | null {
  if (items.length === 0) return null;
  if (items.length === 1) return items[0] ?? null;

  const weights = items.map(weightOf);
  const minimum = Math.min(...weights);
  const range = Math.max(...weights) - minimum;
  // A flat range means "no preference": fall back to uniform weights.
  const floor = range > 0 ? range * MIN_WEIGHT_SHARE : 1;
  const shifted = weights.map((weight) => weight - minimum + floor);

  const total = shifted.reduce((sum, weight) => sum + weight, 0);
  if (total <= 0) return items[randomInt(rng, items.length)] ?? null;

  let cursor = rng() * total;
  for (let index = 0; index < items.length; index += 1) {
    cursor -= shifted[index] ?? 0;
    if (cursor <= 0) return items[index] ?? null;
  }

  return items[items.length - 1] ?? null;
}

/** Fisher–Yates shuffle returning a NEW array; the input is not touched. */
export function shuffle<T>(rng: Rng, items: readonly T[]): readonly T[] {
  const result = [...items];
  for (let i = result.length - 1; i > 0; i -= 1) {
    const j = randomInt(rng, i + 1);
    const a = result[i]!;
    const b = result[j]!;
    result[i] = b;
    result[j] = a;
  }
  return result;
}
