import { describe, expect, it } from 'vitest';

import { createRng, randomInt, shuffle, weightedPick } from './random';

const SEED = 20_260_810;
const DRAWS = 2000;

describe('createRng', () => {
  it('produces the same sequence for the same seed', () => {
    const a = createRng(SEED);
    const b = createRng(SEED);
    const first = Array.from({ length: 20 }, () => a());
    const second = Array.from({ length: 20 }, () => b());

    expect(first).toEqual(second);
  });

  it('produces different sequences for different seeds', () => {
    const a = createRng(1);
    const b = createRng(2);

    expect(Array.from({ length: 10 }, () => a())).not.toEqual(
      Array.from({ length: 10 }, () => b()),
    );
  });

  it('stays within [0, 1)', () => {
    const rng = createRng(SEED);
    for (let i = 0; i < DRAWS; i += 1) {
      const value = rng();
      expect(value).toBeGreaterThanOrEqual(0);
      expect(value).toBeLessThan(1);
    }
  });

  it('covers the unit interval reasonably evenly', () => {
    const rng = createRng(SEED);
    const buckets = new Array<number>(10).fill(0);
    for (let i = 0; i < DRAWS; i += 1) {
      const bucket = Math.min(9, Math.floor(rng() * 10));
      buckets[bucket] = (buckets[bucket] ?? 0) + 1;
    }
    // A fair generator puts ~200 in each bucket; allow generous slack.
    for (const count of buckets) {
      expect(count).toBeGreaterThan(120);
      expect(count).toBeLessThan(280);
    }
  });

  it('truncates a fractional seed rather than failing', () => {
    expect(createRng(1.9)()).toBe(createRng(1)());
  });
});

describe('randomInt', () => {
  it('stays within bounds', () => {
    const rng = createRng(SEED);
    for (let i = 0; i < DRAWS; i += 1) {
      const value = randomInt(rng, 5);
      expect(Number.isInteger(value)).toBe(true);
      expect(value).toBeGreaterThanOrEqual(0);
      expect(value).toBeLessThan(5);
    }
  });

  it('returns 0 for a non-positive bound', () => {
    const rng = createRng(SEED);
    expect(randomInt(rng, 0)).toBe(0);
    expect(randomInt(rng, -3)).toBe(0);
  });
});

describe('weightedPick', () => {
  it('returns null for an empty list', () => {
    expect(weightedPick(createRng(SEED), [], () => 1)).toBeNull();
  });

  it('returns the only item without consuming randomness', () => {
    expect(weightedPick(createRng(SEED), ['борщ'], () => 0)).toBe('борщ');
  });

  it('favours the heavier item', () => {
    const rng = createRng(SEED);
    const weights: Record<string, number> = { light: 1, heavy: 9 };
    const counts: Record<string, number> = { light: 0, heavy: 0 };

    for (let i = 0; i < DRAWS; i += 1) {
      const picked = weightedPick(rng, ['light', 'heavy'], (item) => weights[item] ?? 0);
      if (picked !== null) counts[picked] = (counts[picked] ?? 0) + 1;
    }

    expect(counts.heavy).toBeGreaterThan((counts.light ?? 0) * 2);
  });

  it('keeps a negatively scored candidate reachable', () => {
    // Dish scores go negative; the worst option must stay possible, or variety
    // collapses whenever every candidate scores badly.
    const rng = createRng(SEED);
    const weights: Record<string, number> = { worst: -5, best: 5 };
    const counts: Record<string, number> = { worst: 0, best: 0 };

    for (let i = 0; i < DRAWS; i += 1) {
      const picked = weightedPick(rng, ['worst', 'best'], (item) => weights[item] ?? 0);
      if (picked !== null) counts[picked] = (counts[picked] ?? 0) + 1;
    }

    expect(counts.worst).toBeGreaterThan(0);
    expect(counts.best).toBeGreaterThan(counts.worst ?? 0);
  });

  it('falls back to a uniform choice when all weights are equal', () => {
    const rng = createRng(SEED);
    const counts: Record<string, number> = { a: 0, b: 0, c: 0 };

    for (let i = 0; i < DRAWS; i += 1) {
      const picked = weightedPick(rng, ['a', 'b', 'c'], () => 0);
      if (picked !== null) counts[picked] = (counts[picked] ?? 0) + 1;
    }

    for (const key of ['a', 'b', 'c']) {
      expect(counts[key]).toBeGreaterThan(DRAWS / 6);
    }
  });

  it('is reproducible for a fixed seed', () => {
    const pick = (): (string | null)[] => {
      const rng = createRng(SEED);
      return Array.from({ length: 25 }, () =>
        weightedPick(rng, ['a', 'b', 'c'], (item) => item.charCodeAt(0)),
      );
    };

    expect(pick()).toEqual(pick());
  });
});

describe('shuffle', () => {
  it('does not mutate its input', () => {
    const input = Object.freeze(['a', 'b', 'c', 'd']);
    expect(() => shuffle(createRng(SEED), input)).not.toThrow();
    expect(input).toEqual(['a', 'b', 'c', 'd']);
  });

  it('preserves the multiset of elements', () => {
    const input = ['a', 'b', 'c', 'd', 'e'];
    const result = [...shuffle(createRng(SEED), input)];

    expect(result).toHaveLength(input.length);
    expect([...result].sort()).toEqual([...input].sort());
  });

  it('is reproducible for a fixed seed', () => {
    const input = ['a', 'b', 'c', 'd', 'e', 'f'];
    expect(shuffle(createRng(SEED), input)).toEqual(shuffle(createRng(SEED), input));
  });

  it('handles empty and single-element inputs', () => {
    expect(shuffle(createRng(SEED), [])).toEqual([]);
    expect(shuffle(createRng(SEED), ['x'])).toEqual(['x']);
  });
});
