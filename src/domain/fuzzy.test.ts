import { describe, expect, it } from 'vitest';

import {
  AUTO_MATCH_THRESHOLD,
  SUGGESTION_THRESHOLD,
  findAutoMatch,
  findExactName,
  matchIngredientName,
  normalizeName,
  similarity,
  type IngredientNameIndexEntry,
} from './fuzzy';

/**
 * SPEC §12 asks for real pairs. The two that matter are structurally different:
 *
 * - `помідор` / `помідори свіжі` is INFLECTION — string similarity handles it.
 * - `лук` / `цибуля ріпчаста` is SYNONYMY — only an alias can bridge it, and the
 *   test asserts string similarity does NOT, so the design stays honest.
 */

const index: readonly IngredientNameIndexEntry[] = [
  { id: 1, canonicalName: 'цибуля ріпчаста', aliases: ['лук', 'цибуля', 'onion'] },
  // 'помідор' is deliberately NOT an alias here: the tests below rely on it
  // being resolved by inflection alone.
  { id: 2, canonicalName: 'помідори свіжі', aliases: ['томати'] },
  { id: 3, canonicalName: 'помідори консервовані', aliases: ['томати в соку'] },
  { id: 4, canonicalName: 'сир твердий', aliases: ['сир'] },
  { id: 5, canonicalName: 'сироп кленовий', aliases: [] },
  { id: 6, canonicalName: 'олія соняшникова', aliases: ['олія'] },
  { id: 7, canonicalName: 'морква', aliases: [] },
  { id: 8, canonicalName: 'йогурт натуральний', aliases: [] },
];

describe('normalizeName', () => {
  it('lowercases and collapses separators', () => {
    expect(normalizeName('  Цибуля   Ріпчаста  ')).toBe('цибуля ріпчаста');
    expect(normalizeName('Помідори, свіжі')).toBe('помідори свіжі');
  });

  it('folds Ukrainian diacritics so spellings converge', () => {
    // й -> и and ї -> і after stripping combining marks.
    expect(normalizeName('йогурт')).toBe('иогурт');
    expect(normalizeName('Київ')).toBe('киів');
  });

  it('drops apostrophe variants', () => {
    expect(normalizeName("м'ясо")).toBe('мясо');
    expect(normalizeName('м’ясо')).toBe('мясо');
  });

  it('returns an empty string for input with no letters', () => {
    expect(normalizeName('   ---  ')).toBe('');
  });
});

describe('similarity', () => {
  it('is 1 for the same name regardless of case and spacing', () => {
    expect(similarity('Цибуля  Ріпчаста', 'цибуля ріпчаста')).toBe(1);
  });

  it('is 0 when either side has no letters', () => {
    expect(similarity('', 'морква')).toBe(0);
    expect(similarity('морква', '!!!')).toBe(0);
  });

  it('matches an inflected head noun above the suggestion threshold', () => {
    expect(similarity('помідор', 'помідори свіжі')).toBeGreaterThanOrEqual(
      SUGGESTION_THRESHOLD,
    );
    expect(similarity('цибулі', 'цибуля ріпчаста')).toBeGreaterThanOrEqual(
      SUGGESTION_THRESHOLD,
    );
  });

  it('ignores word order', () => {
    expect(similarity('соняшникова олія', 'олія соняшникова')).toBeGreaterThanOrEqual(
      SUGGESTION_THRESHOLD,
    );
  });

  it('does not relate synonyms that share no letters', () => {
    // This is why aliases exist; see DECISIONS.md.
    expect(similarity('лук', 'цибуля ріпчаста')).toBeLessThan(SUGGESTION_THRESHOLD);
    expect(similarity('томати', 'помідори свіжі')).toBeLessThan(SUGGESTION_THRESHOLD);
  });

  it('does not auto-match a short prefix of an unrelated word', () => {
    // 'сир' (cheese) must never be taken for 'сироп' (syrup) without asking.
    expect(similarity('сир', 'сироп кленовий')).toBeLessThan(AUTO_MATCH_THRESHOLD);
  });

  it('is symmetric', () => {
    expect(similarity('помідор', 'помідори свіжі')).toBeCloseTo(
      similarity('помідори свіжі', 'помідор'),
      10,
    );
  });
});

describe('matchIngredientName', () => {
  it('resolves a synonym through its alias', () => {
    const [best] = matchIngredientName('лук', index);

    expect(best?.canonicalName).toBe('цибуля ріпчаста');
    expect(best?.matchedOn).toBe('alias');
    expect(best?.matchedText).toBe('лук');
    expect(best?.confidence).toBe(1);
  });

  it('resolves томати to помідори свіжі, as SPEC §8 requires', () => {
    const [best] = matchIngredientName('томати', index);

    expect(best?.id).toBe(2);
    expect(best?.canonicalName).toBe('помідори свіжі');
    expect(best?.matchedOn).toBe('alias');
  });

  it('offers both tomato variants for an inflected query', () => {
    const names = matchIngredientName('помідор', index).map((m) => m.canonicalName);

    expect(names).toContain('помідори свіжі');
    expect(names).toContain('помідори консервовані');
  });

  it('ranks the exact match first', () => {
    const matches = matchIngredientName('помідори консервовані', index);
    expect(matches[0]?.canonicalName).toBe('помідори консервовані');
    expect(matches[0]?.confidence).toBe(1);
  });

  it('returns nothing for an empty query', () => {
    expect(matchIngredientName('', index)).toEqual([]);
    expect(matchIngredientName('  ', index)).toEqual([]);
  });

  it('returns nothing for a name unlike anything in the catalogue', () => {
    expect(matchIngredientName('квіноа', index)).toEqual([]);
  });

  it('respects the suggestion limit', () => {
    expect(matchIngredientName('помідор', index, { limit: 1 })).toHaveLength(1);
  });

  it('honours a custom threshold', () => {
    const strict = matchIngredientName('помідор', index, { threshold: 0.99 });
    expect(strict).toEqual([]);
  });

  it('is deterministic and sorted by descending confidence', () => {
    const first = matchIngredientName('помідор', index);
    const second = matchIngredientName('помідор', index);

    expect(first).toEqual(second);
    const confidences = first.map((match) => match.confidence);
    expect([...confidences].sort((a, b) => b - a)).toEqual(confidences);
  });
});

describe('findAutoMatch', () => {
  it('accepts an exact canonical name without asking', () => {
    expect(findAutoMatch('цибуля ріпчаста', index)?.id).toBe(1);
  });

  it('accepts an exact alias without asking', () => {
    expect(findAutoMatch('onion', index)?.id).toBe(1);
  });

  it('refuses to decide on a merely plausible match', () => {
    // 'помідор' scores well but not 0.90+; a human or the model must choose,
    // which is what keeps duplicates out of the catalogue.
    expect(findAutoMatch('помідор', index)).toBeNull();
  });
});

describe('findExactName', () => {
  it('matches ignoring case and extra whitespace', () => {
    expect(findExactName('  Цибуля   Ріпчаста ', index)?.id).toBe(1);
  });

  it('matches an alias', () => {
    const match = findExactName('Томати', index);
    expect(match?.id).toBe(2);
    expect(match?.matchedOn).toBe('alias');
  });

  it('does not match a near-duplicate', () => {
    expect(findExactName('цибуля ріпчата', index)).toBeNull();
  });

  it('returns null for an empty query', () => {
    expect(findExactName('   ', index)).toBeNull();
  });
});
