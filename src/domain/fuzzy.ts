/**
 * Ingredient name matching (SPEC §8).
 *
 * This is the highest-risk piece of the project. If `цибуля`, `лук` and
 * `цибуля ріпчаста` become three rows, the generator stops finding ingredient
 * overlap and the shopping list turns to noise. Every write path runs through
 * here before creating a new ingredient.
 *
 * Division of labour:
 *
 * - String similarity handles SPELLING and INFLECTION
 *   (`помідор` → `помідори свіжі`, `цибулі` → `цибуля ріпчаста`).
 * - Aliases handle SYNONYMY, which no string metric can reach
 *   (`лук` → `цибуля ріпчаста`, `томати` → `помідори свіжі`).
 *
 * Both are searched together, so a caller only ever needs `matchIngredientName`.
 */

/** Below this, a candidate is not worth showing to a human or a model. */
export const SUGGESTION_THRESHOLD = 0.55;

/** At or above this, the match is taken without asking. */
export const AUTO_MATCH_THRESHOLD = 0.9;

export const DEFAULT_SUGGESTION_LIMIT = 5;

/** Length of the crude stem used to absorb Ukrainian case endings. */
const STEM_LENGTH = 5;

/** Score for "the query is the head of this name": `помідор` vs `помідори свіжі`. */
const PARTIAL_NAME_SCORE = 0.85;

const TRIGRAM_SIZE = 3;

/**
 * Normalises a name for comparison.
 *
 * NFD + stripping combining marks folds `й`→`и`, `ї`→`і`, `ё`→`е` and Latin
 * diacritics, which is what makes cross-spelling matching work. Unlike SPEC §8's
 * shorthand ("remove spaces") whitespace is COLLAPSED rather than deleted:
 * token boundaries are what let `олія соняшникова` match `соняшникова олія`.
 */
export function normalizeName(input: string): string {
  return input
    .normalize('NFD')
    .replace(/\p{M}+/gu, '')
    .toLowerCase()
    // Apostrophe variants in Ukrainian ("м'ясо") carry no matching signal.
    .replace(/['’ʼ`]/g, '')
    // Everything else non-alphanumeric becomes a token separator.
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}

function tokenize(normalized: string): readonly string[] {
  return normalized.length === 0 ? [] : normalized.split(' ');
}

function toStem(token: string): string {
  return token.slice(0, STEM_LENGTH);
}

function clamp01(value: number): number {
  if (value < 0) return 0;
  if (value > 1) return 1;
  return value;
}

function trigrams(value: string): ReadonlySet<string> {
  // Padding weights the first and last characters, which carry the most signal.
  const padded = `  ${value} `;
  const result = new Set<string>();
  for (let i = 0; i + TRIGRAM_SIZE <= padded.length; i += 1) {
    result.add(padded.slice(i, i + TRIGRAM_SIZE));
  }
  return result;
}

/** Sørensen–Dice coefficient over trigram sets. */
function trigramDice(a: string, b: string): number {
  const setA = trigrams(a);
  const setB = trigrams(b);
  if (setA.size === 0 || setB.size === 0) return 0;

  let shared = 0;
  for (const gram of setA) {
    if (setB.has(gram)) shared += 1;
  }
  return (2 * shared) / (setA.size + setB.size);
}

/**
 * Classic two-row Levenshtein distance. Both rows are pre-filled to full
 * length, so indexed reads are always defined; the non-null assertions keep
 * `noUncheckedIndexedAccess` from forcing unreachable branches.
 */
function levenshtein(a: string, b: string): number {
  if (a === b) return 0;
  if (a.length === 0) return b.length;
  if (b.length === 0) return a.length;

  let previous: number[] = Array.from({ length: b.length + 1 }, (_, index) => index);
  let current: number[] = new Array<number>(b.length + 1).fill(0);

  for (let i = 1; i <= a.length; i += 1) {
    current[0] = i;
    const codeA = a.charCodeAt(i - 1);
    for (let j = 1; j <= b.length; j += 1) {
      const substitution = codeA === b.charCodeAt(j - 1) ? 0 : 1;
      current[j] = Math.min(
        current[j - 1]! + 1,
        previous[j]! + 1,
        previous[j - 1]! + substitution,
      );
    }
    const swap = previous;
    previous = current;
    current = swap;
  }

  return previous[b.length]!;
}

function levenshteinRatio(a: string, b: string): number {
  const longest = Math.max(a.length, b.length);
  if (longest === 0) return 0;
  return 1 - levenshtein(a, b) / longest;
}

/** Dice coefficient over token stems: absorbs case endings and word order. */
function stemDice(a: string, b: string): number {
  const stemsA = new Set(tokenize(a).map(toStem));
  const stemsB = new Set(tokenize(b).map(toStem));
  if (stemsA.size === 0 || stemsB.size === 0) return 0;

  let shared = 0;
  for (const stem of stemsA) {
    if (stemsB.has(stem)) shared += 1;
  }
  return (2 * shared) / (stemsA.size + stemsB.size);
}

/**
 * Scores "the shorter name is contained in the longer one as whole words".
 *
 * The word-boundary check matters: a bare prefix test would score `сир`
 * (cheese) against `сироп` (syrup) as a strong match.
 */
function containmentScore(a: string, b: string): number {
  const [short, long] = a.length <= b.length ? [a, b] : [b, a];
  if (short.length === 0) return 0;

  if (long.startsWith(`${short} `) || long.endsWith(` ${short}`)) return PARTIAL_NAME_SCORE;

  const shortTokens = tokenize(short);
  if (shortTokens.length === 0) return 0;

  const longStems = new Set(tokenize(long).map(toStem));
  const everyTokenPresent = shortTokens.every((token) => longStems.has(toStem(token)));
  return everyTokenPresent ? PARTIAL_NAME_SCORE : 0;
}

/**
 * Similarity of two ingredient names in [0, 1].
 *
 * Several metrics are combined by taking the best: each catches a different
 * failure mode, and a weighted blend would drag every strong signal down
 * toward the mean.
 */
export function similarity(a: string, b: string): number {
  const normalizedA = normalizeName(a);
  const normalizedB = normalizeName(b);

  if (normalizedA.length === 0 || normalizedB.length === 0) return 0;
  if (normalizedA === normalizedB) return 1;

  return clamp01(
    Math.max(
      trigramDice(normalizedA, normalizedB),
      levenshteinRatio(normalizedA, normalizedB),
      stemDice(normalizedA, normalizedB),
      containmentScore(normalizedA, normalizedB),
    ),
  );
}

/** Minimal projection of an ingredient needed to match names against it. */
export type IngredientNameIndexEntry = {
  readonly id: number;
  readonly canonicalName: string;
  readonly aliases: readonly string[];
};

export type IngredientMatch = {
  readonly id: number;
  readonly canonicalName: string;
  readonly confidence: number;
  readonly matchedOn: 'canonical' | 'alias';
  /** The canonical name or alias that produced `confidence`. */
  readonly matchedText: string;
};

export type MatchOptions = {
  readonly threshold?: number;
  readonly limit?: number;
};

/** Best score for one entry, across its canonical name and every alias. */
function bestEntryMatch(query: string, entry: IngredientNameIndexEntry): IngredientMatch {
  let best: IngredientMatch = {
    id: entry.id,
    canonicalName: entry.canonicalName,
    confidence: similarity(query, entry.canonicalName),
    matchedOn: 'canonical',
    matchedText: entry.canonicalName,
  };

  for (const alias of entry.aliases) {
    const confidence = similarity(query, alias);
    if (confidence > best.confidence) {
      best = {
        id: entry.id,
        canonicalName: entry.canonicalName,
        confidence,
        matchedOn: 'alias',
        matchedText: alias,
      };
    }
  }

  return best;
}

/**
 * Ranked candidates for a free-text ingredient name.
 *
 * Ordering is deterministic — confidence, then name — so the same query always
 * produces the same suggestion list for the same catalogue.
 */
export function matchIngredientName(
  query: string,
  index: readonly IngredientNameIndexEntry[],
  options: MatchOptions = {},
): readonly IngredientMatch[] {
  const threshold = options.threshold ?? SUGGESTION_THRESHOLD;
  const limit = options.limit ?? DEFAULT_SUGGESTION_LIMIT;

  if (normalizeName(query).length === 0) return [];

  return index
    .map((entry) => bestEntryMatch(query, entry))
    .filter((match) => match.confidence >= threshold)
    .sort(
      (a, b) =>
        b.confidence - a.confidence ||
        a.canonicalName.localeCompare(b.canonicalName, 'uk'),
    )
    .slice(0, limit);
}

/**
 * The single candidate confident enough to use without asking, or `null`.
 * Used when resolving recipe lines coming from MCP or an import.
 */
export function findAutoMatch(
  query: string,
  index: readonly IngredientNameIndexEntry[],
): IngredientMatch | null {
  const [best] = matchIngredientName(query, index, {
    threshold: AUTO_MATCH_THRESHOLD,
    limit: 1,
  });
  return best ?? null;
}

/**
 * Entry whose canonical name or alias equals the query after normalisation.
 *
 * This is the hard duplicate guard: creating `Цибуля Ріпчаста` when
 * `цибуля ріпчаста` exists must be refused outright, not merely suggested.
 */
export function findExactName(
  query: string,
  index: readonly IngredientNameIndexEntry[],
): IngredientMatch | null {
  const normalizedQuery = normalizeName(query);
  if (normalizedQuery.length === 0) return null;

  for (const entry of index) {
    if (normalizeName(entry.canonicalName) === normalizedQuery) {
      return {
        id: entry.id,
        canonicalName: entry.canonicalName,
        confidence: 1,
        matchedOn: 'canonical',
        matchedText: entry.canonicalName,
      };
    }
    for (const alias of entry.aliases) {
      if (normalizeName(alias) === normalizedQuery) {
        return {
          id: entry.id,
          canonicalName: entry.canonicalName,
          confidence: 1,
          matchedOn: 'alias',
          matchedText: alias,
        };
      }
    }
  }

  return null;
}
