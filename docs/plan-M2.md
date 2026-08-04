# M2 — Generator and shopping list

**Goal (SPEC §13).** Generation on the seed catalogue produces a sensible week —
calories inside the band, no dish repeating, and ingredient overlap measurably
better than random — plus a shopping list that rounds to real pack sizes.

## Scope

### 1. `domain/generator/`

Greedy fill + weighted random pick + repair pass, per SPEC §5. Not a solver: with
32 dishes, variety and comprehensibility matter more than optimality.

| Module | Responsibility |
| --- | --- |
| `types.ts` | `GenerateInput`, `GenerateResult`, `PlannedSlot`, default weights |
| `constraints.ts` | The five hard constraints, plus the day-budget filter |
| `scoring.ts` | The five score components from SPEC §5 |
| `leftovers.ts` | The leftovers pass |
| `index.ts` | Day-by-day orchestration with retry and repair |

Design points worth stating before the code exists:

- **Slots are identified by `date|mealType`, not by row id.** The generator runs
  before anything is persisted, so `covered_by_slot_id` has no value to point at
  yet. It emits `coveredBySlotKey` and the service resolves keys to ids on save.
- **A dish with no computable calories is not a candidate.** Hard constraint 3 is
  a calorie band; it cannot be honoured for a dish whose energy is unknown.
  Excluding it is the only alternative to inventing a number, and the exclusion is
  reported rather than silent.
- **Where calories are a lower bound, so is the day total.** Partially-known
  dishes stay eligible using their known sum. This is consistent with SPEC §0
  calling the whole figure approximate, and the UI already marks it.
- **The leftovers pass must not break the calorie band.** Marking a slot as
  covered replaces its dish with the source dish, which changes that day's total.
  Each assignment is applied only if both affected days stay inside
  `[dailyKcalMin, dailyKcalMax]`.
- **Never fabricate a dish to fill a slot.** After the retry budget is spent, the
  result carries the unfilled slots explicitly (SPEC §5 step 4).

### 2. `domain/shopping/`

Pure `menu → ShoppingList`, per SPEC §6. Slots with `coveredBySlotId` contribute
nothing — that is the easiest way to buy everything twice.

Aggregation is keyed on `(ingredientId, resolvedUnit)`, not on `ingredientId`
alone: an ingredient counted in pieces with no `avg_weight_g` stays in pieces
(SPEC §4), so one ingredient can legitimately produce two lines rather than one
wrong one.

### 3. Services

`services/menus.ts` — generate, persist, fetch, replace one slot, lock a slot.
`services/shopping.ts` — build the list and toggle the checkboxes.

Regenerating one slot must not touch the rest of the week (SPEC §7), so slot
replacement runs the scorer over that slot alone rather than re-running the week.

### 4. Web

| Route | Contents |
| --- | --- |
| `/` | The real week grid, 7×3, with today first and leftovers visually distinct |
| `/menu/new` | Parameters → preview → regenerate a slot → save |
| `/menu/[id]/shopping` | Mobile-first list, checkboxes, copy-as-text, per-dish breakdown |

## Tests

Mandatory per SPEC §12:

- **Property test, 200 runs with different seeds:** no generated menu ever
  violates a hard constraint. This is the test that matters — the failure mode is
  a menu that looks fine and quietly repeats a dish three days running.
- **Determinism:** identical seed produces an identical menu.
- **Overlap beats baseline:** compare against the same generator with
  `W_OVERLAP = 0`, over many seeds, and record the numbers in the PR. SPEC §13
  requires the comparison, not just the claim.
- **Conservation law:** aggregated shopping quantities equal the sum over dishes;
  slots covered by leftovers add nothing.
- **Pack rounding:** `ceil`, with leftover reported.

## Acceptance — measured

- [x] Property test: 200 seeds plus 10 further catalogues, no hard constraint ever
      violated
- [x] Determinism: identical seed → identical menu
- [x] **Overlap beats baseline.** On the real seed catalogue, 60 seeds,
      `W_OVERLAP` 0 vs 0.8:

      | | baseline | tuned | change |
      | --- | --- | --- | --- |
      | distinct ingredients per week | 37.6 | 32.4 | **−13.8%** |
      | ingredient reuse ratio | 0.492 | 0.551 | **+12%** |
      | leftover slots per week | 4.08 | 4.83 | +18% |

- [x] Generation on the seed catalogue is sensible: 21 slots filled, every day
      inside the calorie band, and leftovers doing real work — one pot of
      сочевичний суп cooked Monday for 6 servings covers Tuesday and Wednesday
      lunch
- [x] Conservation law and pack rounding covered
- [x] Playwright smoke run green: add a dish → generate → shopping list
- [x] Domain coverage 96.6% lines, 85.0% branches

## Risks

- **Thin catalogue for a meal type.** With `minDaysBetweenRepeats` at 10 and a
  7-day week, a meal type needs 7 distinct dishes or generation cannot succeed.
  The seed has 10 breakfasts, 20 lunches, 21 dinners; the failure must still be
  reported clearly rather than looping.
- **Greedy dead ends.** Filling a day one slot at a time can leave the last slot
  with no candidate inside the remaining budget. Hence per-day retry with a fresh
  random path, and a reserve so early slots cannot eat the whole budget.
- **`perishableRisk` is inherently greedy.** The first dish introducing dill is
  penalised even if a later dish would have used it. That is a property of a
  single-pass generator, not a bug, and the overlap bonus compensates in the
  other direction.
- **Float drift in aggregation.** Summing converted amounts accumulates error;
  the conservation test compares with a tolerance rather than exact equality.
