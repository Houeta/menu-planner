# M1 — Catalogue

**Goal (SPEC §13).** Ingredients and dishes are fully manageable from the web UI,
with fuzzy autocomplete and live calorie feedback, on top of a real seed
catalogue.

Acceptance from the spec, restated as things to measure:

- A dish with 10 ingredients can be entered in under two minutes.
- Typing `лук` offers `цибуля ріпчаста` instead of creating a second row.
- The seed set loads with one command.

## Scope

### 1. Row mapping — `src/db/mappers.ts`

Drizzle rows are not domain objects: booleans arrive as `0`/`1`, `meal_types` as
JSON, and nullable columns as `null` rather than absent. One mapping module keeps
that translation in a single place so services never leak row shapes upward.

### 2. Shared Zod schemas — `src/schemas/`

`ingredient.ts`, `dish.ts`, `rating.ts`. One schema per concept, imported by
Server Actions now and by MCP tools and bot handlers in M4/M5 without
redefinition. Enum members come from `domain/types.ts`, so the database, the
validator and the UI cannot drift apart.

### 3. Services — `src/services/`

The only entry point to business logic. Web, MCP and Telegram are equal clients.

**`errors.ts`** — a typed error hierarchy that serialises to the exact structured
shape SPEC §8 specifies, `unknown_ingredients` with per-input suggestions
included. The MCP layer in M4 must be able to return it verbatim; if that shape
is invented later at the MCP boundary, the browser and the AI channel will
disagree about what a validation failure is.

**`ingredients.ts`**

- `list` / `search` — fuzzy over canonical names *and* aliases.
- `resolveNames(names)` — the heart of M1. Takes free-text names, returns
  resolved ids plus an `unresolved` list carrying suggestions and confidence.
  Shared verbatim by the dish form and by `create_dish` over MCP.
- `create` — refuses on an exact normalised name/alias collision, and refuses on
  a fuzzy match above the suggestion threshold unless `confirmNew` is passed.
- `addAlias`, `update`.
- `merge(fromId, intoId)` — moves `dish_ingredients` and aliases, then deletes
  the duplicate. In one transaction, and it must cope with both dishes already
  referencing the target (composite primary key collision) by summing amounts
  rather than failing.
- `remove` — refuses while any dish references the ingredient (SPEC §3).

**`dishes.ts`** — `list`, `get`, `create`, `update`, `archive`. Creation is
atomic: ingredients are resolved *before* any write, and either the whole dish
lands or nothing does.

**`users.ts`**, **`ratings.ts`** — needed now because the dish card shows both
people's scores, and the generator reads them in M2.

### 4. Seed catalogue — `src/db/seed/`

~80 ingredients and 25 dishes of ordinary Ukrainian home cooking, idempotent so
re-running is safe.

Two things make this data load-bearing rather than decorative:

- **Aliases are correctness, not convenience.** `лук`→`цибуля ріпчаста` and
  `томати`→`помідори свіжі` are only reachable through aliases, so the seed set
  is what makes SPEC §8's own worked example behave as documented.
- **20+ dishes is a hard prerequisite for M2.** SPEC §5 is explicit that a
  generator cannot be evaluated on five dishes, because every algorithm looks
  identical at that size.

Calories come from ordinary reference values for raw ingredients. Where a value
is genuinely unknown it is left `null` — the whole point of the unknown-calorie
handling is that it must be exercised by real data, not hypothetical.

**This catalogue is a starting point to be curated, not a claim about what you
eat.** It exists so the generator has something to chew on; replacing entries via
the UI or MCP is expected.

### 5. Web UI

| Route | Contents |
| --- | --- |
| `/dishes` | Search, filter by meal type, both ratings, empty state that invites the first dish |
| `/dishes/[id]` | Ingredients, computed calories with unknowns marked, recipe link, ratings |
| `/dishes/new` | The form below |
| `/ingredients` | Reference list: calories, packs, category, aliases, merge |

The dish form is the most frequent manual operation in the whole product, so it
gets the attention:

- Autocomplete searches canonical names and aliases, shows calories inline, and
  only offers to create a new ingredient after every suggestion has been
  declined.
- **Live calorie total while ingredients are typed.** This is free architecture
  payoff: `domain/kcal.ts` is pure TypeScript with no server dependency, so the
  same function that computes the stored value runs in the browser. No API
  round-trip, no second implementation to drift.
- Unknown calories are shown as unknown. Never as `0`.

shadcn/ui primitives only, unpolished on purpose — SPEC §13 puts the design pass
in M3, after the flow has been used on real data.

## Out of scope

Generator and shopping list (M2), design pass (M3), MCP server (M4), Telegram
(M5), retailers (M6). Authentication stays on `AUTH_MODE=dev`; the proxy and
passphrase modes are wired in M5 when the bot needs to know who is who.

## Order of work

1. Mappers and Zod schemas.
2. `errors.ts`, then `ingredients.ts` — `resolveNames` and `merge` first, since
   everything else leans on them.
3. `dishes.ts`, `users.ts`, `ratings.ts`.
4. Seed catalogue; verify it loads and that `лук` resolves.
5. shadcn primitives, then the four routes, form last.
6. Verify against the acceptance criteria.

## Tests

Services are integration-tested against a temporary SQLite file, not mocked —
the behaviour worth protecting (atomic dish creation, merge with a primary-key
collision, refusal to delete an ingredient in use) lives in the SQL, and a mock
would assert the mock.

SPEC §12 excludes React components, so the form is covered by the M2 Playwright
smoke run instead.

## Risks

- **Merge with a composite-key collision.** If both the source and the target
  ingredient appear in the same dish, moving rows violates
  `PRIMARY KEY (dish_id, ingredient_id)`. Amounts must be summed. Explicit test.
- **Unit mismatch on merge.** Two ingredients can have different `base_unit`
  (`pcs` vs `g`). Merging then silently reinterprets every amount, so the service
  refuses unless the base units match or the amounts are convertible.
- **Seed idempotency.** Re-running seed must not duplicate rows or fail on the
  unique alias index.
- **Ukrainian collation.** SQLite has no locale-aware collation, so sorting and
  case-insensitive search use the normalised form from `domain/fuzzy.ts` rather
  than SQL `LOWER()`, which does not handle Cyrillic.
