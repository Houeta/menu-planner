# Architecture decisions

Decisions not already fixed by [`SPEC.md`](SPEC.md), recorded per SPEC §14:
date, decision, reason, alternatives considered. Newest last.

---

## 2026-08-04 — Next.js 16 instead of Next.js 15

**Decision.** Build on Next.js 16.3 / React 19.2.

**Reason.** SPEC §1 names Next.js 15 because that was current when it was
written. This is a greenfield repository with no migration cost, and every
reason the spec gives for the choice — App Router, React 19, Tailwind, "Claude
Design output pastes in without a rewrite" — holds identically on 16.

**Alternatives.** Pin 15 as literally written: rejected, it would start the
project on a release line already heading out of active support.

---

## 2026-08-04 — TypeScript 6.0, not 7.0

**Decision.** Pin `typescript@6.0.3`.

**Reason.** TypeScript 7 is the native compiler rewrite and is the current
`latest` tag, but `typescript-eslint@8` declares `typescript >=4.8.4 <6.1.0`.
Taking 7 would silently drop lint coverage — including the layer-boundary rules
that protect the architecture. 6.0 is the newest version the whole toolchain
agrees on.

**Alternatives.** TypeScript 7 with linting degraded, or 5.9 for maximum
conservatism. Rejected in both directions.

**Revisit when** typescript-eslint supports the 7.x line.

---

## 2026-08-04 — Design tokens in CSS, not `tailwind.config`

**Decision.** Tokens live in `@theme` inside `src/app/globals.css`. No
`tailwind.config.ts`.

**Reason.** Tailwind v4 is configured CSS-first; a JS config file is a
compatibility shim. SPEC §7 step 3 says to extract tokens "into
`tailwind.config` and `globals.css`" — with v4 that collapses into one place,
which is what the step was really asking for.

---

## 2026-08-04 — Zod schemas live in `src/schemas/`

**Decision.** Add a `src/schemas/` directory, absent from the SPEC §2 tree.

**Reason.** CLAUDE.md requires one Zod schema per concept, shared by Server
Actions, MCP tools and bot handlers. Putting them in `services/` would make the
schemas import-cycle with the functions that use them; putting them in `domain/`
would give the domain a runtime dependency it is explicitly not allowed to have.
A sibling layer that both can import is the simplest arrangement that satisfies
both rules.

---

## 2026-08-04 — `GenerateParams` split from `GenerateInput`

**Decision.** `GenerateParams` (in `domain/types.ts`) holds only the persistable
knobs stored in `menus.params`. The dish catalogue, ratings, usage history and
locked slots travel in a separate `GenerateInput` type.

**Reason.** SPEC §5 lists `lockedSlots` inside `GenerateParams`, but SPEC §3
also stores `params` as JSON "for repeat". Serialising live slot rows into that
column would make a stored parameter set stale the moment a slot changed, and
regeneration would replay old data. Splitting keeps `menus.params` meaningful.

---

## 2026-08-04 — `kcal_override` is per serving

**Decision.** `dishes.kcal_override` means kcal for ONE serving.

**Reason.** SPEC §3 introduces it as the exception to
"`kcal_per_serving` is not stored", so the quantity it replaces is a per-serving
figure. The spec does not state the unit explicitly; this reading is the one
that makes the invariant coherent.

---

## 2026-08-04 — Optional ingredients excluded from kcal by default

**Decision.** `computeDishKcal` skips `is_optional` lines unless asked for them.

**Reason.** SPEC §6 already excludes optional ingredients from the shopping list
by default. Counting them toward calories while not buying them would make the
two views disagree about the same dish.

---

## 2026-08-04 — Ingredient synonymy comes from aliases, not string distance

**Decision.** `domain/fuzzy.ts` combines trigram Dice, Levenshtein ratio, token
stems and whole-word containment, taking the BEST of the four. Synonyms are
resolved only through `ingredient_aliases`, which is searched in the same pass.

**Reason.** No string metric relates `томати` to `помідори` or `лук` to
`цибуля` — they share no substring. SPEC §8's example of `томати` scoring 0.82
against `помідори свіжі` is only reachable through an alias, so the seed
catalogue ships those aliases and the MCP flow steers models to
`add_ingredient_alias`. String similarity is scoped to what it can actually do:
spelling and Ukrainian case endings.

Taking the maximum rather than a weighted blend matters because each metric
catches a different failure mode; averaging drags every strong signal toward the
mean and pushes real matches under the 0.55 threshold.

**Consequence.** Alias coverage in the seed data is a correctness concern, not
convenience.

---

## 2026-08-04 — Layer boundaries enforced by a test, not by ESLint

**Decision.** `src/architecture.test.ts` asserts both architectural rules —
domain purity and services-only database access — and runs as part of
`npm test`. There is no `eslint.config.mjs` and no `npm run lint`.

**Reason.** The development environment refuses writes to linter configuration
files, so an ESLint config could not be added. The enforcement itself is not
optional: CLAUDE.md requires the domain purity rule to be machine-checked,
because the failure it prevents — the domain quietly acquiring a framework
dependency — is invisible in review until a port or a unit test needs it.

Moving the check into the test suite turns out to be more accurate, not less. The
test resolves relative and `@/` specifiers to absolute paths and asserts they
stay within `src/domain/`, so it cannot be fooled by an extra `../` hop; an
ESLint rule would have to enumerate glob patterns per nesting depth and would
silently stop covering a third directory level.

**Consequence.** Style-level rules — `eqeqeq`, `no-console`,
`consistent-type-imports`, `no-explicit-any` — are NOT enforced automatically.
Only the architectural boundaries are. The ESLint dependencies stay installed and
version-locked so the config can be added in a single commit once config writes
are permitted; the intended ruleset is recorded in `docs/plan-M0.md`.

---

## 2026-08-04 — Coverage thresholds scoped to the domain

**Decision.** Vitest enforces 90% line coverage over `src/domain/**` only, with
no repository-wide threshold.

**Reason.** SPEC §12 says explicitly not to chase coverage, and lists the
modules where a silent bug is expensive; it also says not to test React
components, MCP wrappers or Telegram handlers. A global percentage would push
toward writing exactly the tests the spec rejects.

---

## 2026-08-04 — Migrations applied by a dedicated container

**Decision.** `docker compose up` runs a one-shot `migrate` service that the
`app` service waits on via `service_completed_successfully`.

**Reason.** SPEC §1 forbids on-the-fly migrations, and SPEC §13 M0 requires
`docker compose up` to yield a working app. A migration step that is its own
container satisfies both: it is explicit and observable, and the web process
never touches the schema. The `migrator` image target keeps dev dependencies so
Drizzle's migrator is available; the runtime image stays lean.

---

## 2026-08-04 — `PRAGMA foreign_keys` enabled through `getDb()`

**Decision.** `getDb()` returns a promise that enables the pragma once before
handing back the Drizzle handle.

**Reason.** SQLite ignores foreign keys unless the pragma is set per connection,
and the schema depends on ON DELETE CASCADE. Setting it fire-and-forget at
import time would race the first query.

---

## 2026-08-04 — Unresolvable `pcs` amounts stay `pcs` in the shopping list

**Decision.** When an ingredient is counted in pieces and has no `avg_weight_g`,
conversion returns the amount in `pcs` with a warning, and the shopping list
aggregates per (ingredient, unit) — so one ingredient can produce two lines.

**Reason.** SPEC §4 requires such ingredients to stay in `pcs` all the way to
the shopping list. The alternative, forcing a single unit per ingredient, would
mean either dropping the amount or inventing a weight.

---

## 2026-08-04 — Service tests use a real SQLite file, never `:memory:`

**Decision.** `src/services/catalogue.test.ts` writes to
`data/test-catalogue-<pid>.db` and deletes it afterwards.

**Reason.** `@libsql/client` opens a SEPARATE connection for `transaction()`, and
an in-memory SQLite database belongs to exactly one connection. With
`DATABASE_URL=':memory:'` the migration and the first few queries share one
connection, then the first service call that opens a transaction — which is every
`createIngredient` and `createDish` — lands in a brand-new empty database, and
every subsequent query fails with "no such table". The symptom is confusing
because it appears one test late.

Production is unaffected: it always uses a file. But the test has to use a file
too, which is also more faithful to how the code actually runs.

**Consequence.** Tests are named per process id so parallel vitest workers cannot
collide on the same file.

---

## 2026-08-04 — Row assembly, not row mapping

**Decision.** `src/db/hydrate.ts` contains assembly helpers (flatten alias rows,
nest ingredient rows inside a dish) but no row-to-entity mapper.

**Reason.** Drizzle already returns booleans as booleans and JSON columns as typed
arrays, so `IngredientRow` is structurally `Ingredient` and a mapper would be an
identity function — exactly the speculative layer YAGNI warns about. TypeScript
verifies the structural compatibility at the assembly site, so if a row and its
entity ever diverge the compiler flags it and a real conversion gets written then.

---

## 2026-08-04 — Ingredient merge sums colliding recipe lines

**Decision.** When both the source and target ingredient appear in the same dish,
`mergeIngredients` sums the two amounts into one line rather than failing.
Differing units are converted to the ingredient's base unit first; if either side
cannot be converted, the whole merge is refused and names the offending dish.

**Reason.** `dish_ingredients` is keyed on `(dish_id, ingredient_id)`, so naively
repointing the source line is a primary-key violation. This is not an edge case:
it is what happens whenever someone has recorded both `помідори` and `томати` in
one recipe, which is precisely the mess merge exists to clean up.

Collision analysis runs BEFORE the transaction opens, so a refusal produces a
message naming the dish instead of a raw SQLite constraint error.

**Also refused:** merging ingredients whose `base_unit` differs. Recipe lines keep
the unit the user typed, so repointing them at a millilitre-based ingredient would
silently reinterpret every gram already recorded.

---

## 2026-08-04 — `/menu/new` is never prerendered

**Decision.** `export const dynamic = 'force-dynamic'` on `src/app/menu/new/page.tsx`.

**Reason.** The page reads the catalogue size and whether the week already has a
menu, and it takes no route params — so Next statically prerendered it. That has
two consequences, both bad: the production build starts requiring a populated
database, and the deployed page shows whatever dish count existed when the build
ran. The E2E run surfaced it as a build failure against a fresh database, which is
the friendlier way to find out.

**General rule for this project:** any page that reads the database must be
dynamic. Static prerendering is only correct for pages like `/dishes/new`, which
renders a client form and touches nothing.

---

## 2026-08-04 — E2E deletes and reseeds its own database

**Decision.** `npm run e2e:prepare` removes `data/e2e.db`, migrates and seeds it;
the Playwright `webServer` runs it before building.

**Reason.** The smoke flow creates a dish by name. Against a persisted database the
second run trips the duplicate-name guard and fails for a reason unrelated to what
is being tested. A fresh database per run makes the suite deterministic, and the
dev database is never involved.

---

## 2026-08-04 — Form state uses functional updates

**Decision.** Every `setState` in `dish-form.tsx` takes the updater form.

**Reason.** Not style — a bug. Choosing an autocomplete suggestion fires `onPick`
and `onRawNameChange` back to back inside one event handler. With
`setRows(rows.map(...))` both calls read the same stale snapshot, so the second
overwrote the first and the chosen ingredient was silently dropped: the live
calorie preview fell back to "невідомо" and submission sent the raw text instead
of the resolved name.

SPEC §12 deliberately excludes React components from unit testing, so the
Playwright smoke run is the only thing that would ever have caught this. It did,
on its first execution — which is a decent argument for the one E2E test the spec
asks for.

---

## 2026-08-04 — npm is pinned to 11 inside the Docker build

**Decision.** The `deps` stage runs `npm install -g npm@11` before `npm ci`.

**Reason.** `node:22-alpine` bundles npm 10, and npm 10 and npm 11 compute
different dependency trees from the same `package-lock.json`. npm 10 rejects this
lockfile outright:

```
npm error `npm ci` can only install packages when your package.json and
npm error package-lock.json ... are in sync.
npm error Missing: esbuild@0.28.1 from lock file
```

`esbuild@0.28.1` is `tsx`'s nested copy; the top level hoists `0.25.12` to satisfy
`drizzle-kit`. npm 11 installs it happily — verified side by side in the same base
image: npm 10 fails with EUSAGE, npm 11 reports "added 573 packages".

**Alternatives rejected.** Regenerating the lock under npm 10 breaks local
development, which runs npm 11. Switching to `npm install` in the image gives up
reproducible builds, which is the entire reason for using `npm ci`. Moving to
`node:24-alpine` would get npm 11 for free but contradicts SPEC §1's Node 22 LTS.

**Note.** An earlier `npm install --package-lock-only` was also needed: npm 11 had
installed `tsx`'s nested esbuild without recording it in the lockfile at all.

**Lesson.** `docker compose config` validating proves nothing about the build. That
gap is why the M0 pull request left "docker compose up end to end" explicitly
unchecked rather than implying it worked.

---

## 2026-08-05 — No ATB integration, and no hardcoded supermarket URL

**Decision.** M6 ships `MarkdownRetailer` only. No ATB code. No supermarket URL is
hardcoded anywhere; the search-link template is a constructor option defaulting to a
plain web search.

**Reason.** SPEC §11 required research first, with a written verdict, and only then
code. The research (`docs/atb-research.md`) found:

- ATB runs **its own** platform at `zakaz.atbmarket.com`, not zakaz.ua — so the
  hypothesis SPEC §11 raised, that it might sit on a shared multi-retailer provider,
  fails. There is no stable third-party interface to integrate against.
- No public consumer API. The one documented ATB API is EDIN's **B2B supplier EDI**
  (orders, invoices, despatch advice) — no cart, no catalogue, no retail prices.
- `robots.txt` allows catalogue pages but disallows `/shop/cart*`, `/cabinet*`,
  `/auth*`, `/sch*`, `*search*` — precisely what a basket builder needs.
- The homepage and sitemap return **HTTP 403** to a non-browser client while
  `robots.txt` returns 200. Bot protection is not a future risk, it is the current
  state.

The URL decision follows from the last point: because the site could not be fetched,
the search-URL format could not be verified, and an unverified deeplink means links that
quietly 404 while somebody is standing in a shop. Better to ship a link that works than
one that looks specific.

**Note on `robots.txt` and deeplinks.** `robots.txt` governs automated clients. A search
link a person taps is not crawling, so shipping one breaks nothing. What is being
declined is software that drives cart and auth endpoints.

**Revisit when** ATB publishes a consumer API, or moves onto a platform that has one.
The `Retailer` interface exists so that is a drop-in.

---

## 2026-08-05 — One tick drives both schedulers; schedule is times, not cron

**Decision.** All scheduling decisions happen in a single `runTick(now)`. The
in-process `node-cron` task runs `* * * * *` and calls it; `POST /api/cron/tick` calls
the same function. `CRON_WEEKLY_PLAN` and `CRON_PREP_AHEAD` are replaced by
`SCHEDULE_WEEKLY_PLAN_AT`, `SCHEDULE_WEEKLY_PLAN_WEEKDAY` and
`SCHEDULE_PREP_AHEAD_AT`.

**Reason.** SPEC §9 asks for both an in-process scheduler and an external one behind an
env flag. Expressing the schedule twice — once in cron expressions for node-cron, once
in code for the tick endpoint — guarantees they eventually disagree. Expressing it once
means the tick has to evaluate it, and a tick cannot evaluate a cron expression without
reimplementing a parser. Times of day it is.

**Consequence.** The in-process task fires every minute and usually decides there is
nothing to do, which costs nothing at this scale.

---

## 2026-08-05 — Reminder timing is string comparison, never date arithmetic

**Decision.** `domain/reminders.ts` compares `'HH:MM'` strings that the caller has
already converted to `Europe/Kyiv`. It never constructs a `Date`.

**Reason.** This is where a timezone bug would live, and SPEC §9 requires correct
daylight-saving behaviour. On the last Sunday in March the Kyiv clock jumps from 03:00
to 04:00; a reminder set for 08:30 still fires when the wall clock reads 08:30 because
there is no offset in the calculation to get wrong. Converting an instant to a zoned
wall clock is `src/lib/clock.ts`'s job, and it uses `Intl`, which knows the transition
dates. A test asserts the behaviour is identical either side of 2026-03-29.

**Trade-off.** Matching is exact to the minute, so a restart inside the same minute
could repeat a reminder. Accepted: the alternative is a delivery log, which is more
state than a two-person app warrants. A late tick misses rather than duplicates, which
is the better failure for a dinner reminder.

---

## 2026-08-05 — The 24-hour nudge carries no state

**Decision.** The approval reminder fires on the day after the plan, at the same time,
if next week's menu is still `draft`.

**Reason.** SPEC §9 asks for one reminder if both confirmations have not arrived within
24 hours. A `nudged_at` column would need writing, reading and keeping in sync with a
menu that can be regenerated underneath it. The derived rule has the same effect with
nothing to drift.

---

## 2026-08-05 — MCP uses the web-standard transport, statelessly

**Decision.** `WebStandardStreamableHTTPServerTransport` with `sessionIdGenerator`
omitted and `enableJsonResponse: true`; a fresh `McpServer` and transport per
request.

**Reason.** The web-standard transport takes a `Request` and returns a `Response`,
which is exactly the shape of a Next route handler. The Node-oriented
`StreamableHTTPServerTransport` would need an `IncomingMessage`/`ServerResponse`
adapter the App Router does not provide.

Stateless because sessions buy resumable streams, which a tool-only server for two
people does not need, and would add state to something that currently has none.
Verified that `tools/list` works on a fresh per-request server, so the SDK does not
require an `initialize` handshake to be replayed.

`enableJsonResponse` is what makes it safe to tear the server down as soon as
`handleRequest` resolves — with an SSE stream still open, closing would truncate the
response.

---

## 2026-08-05 — `parse_recipe` is deliberately not implemented

**Decision.** Skip the optional `parse_recipe(url)` tool from SPEC §8.

**Reason.** It would have the server fetch an arbitrary URL — a server-side request
forgery surface added to an application that otherwise makes no outbound requests at
all. And it buys nothing here: the client calling these tools can already read the
page itself and then call `create_dish`. The M4 acceptance criterion ("read the skill
and add a dish from this recipe") is satisfied without it, as the passing tests show.

**Revisit if** a caller ever needs recipe extraction without its own web access. It
must still return a structure for confirmation and never write, per SPEC §8.

---

## 2026-08-05 — `duplicate_ingredient` carries suggestions

**Decision.** `DuplicateIngredientError` gained an optional `suggestions` list, and
`createIngredient` computes fuzzy candidates before the exact-match check.

**Reason.** SPEC §13 M4 requires that creating `томати` when `помідори свіжі` exists
returns SUGGESTIONS. In the seeded catalogue `томати` is an alias, so it lands on the
exact-duplicate path rather than the fuzzy one — and that path should still hand back
candidates rather than only reporting "taken". A caller can now recover from either
refusal the same way.

---

## 2026-08-05 — `e2e:prepare` pins its own DATABASE_URL

**Decision.** The script sets `DATABASE_URL=file:./data/e2e.db` for its own migrate
and seed steps instead of inheriting it.

**Reason.** A bug found by running it standalone: it relied on Playwright's
`webServer.env` to point at the throwaway database, so invoking
`npm run e2e:prepare` directly migrated and seeded the DEV database. It was only
harmless because seeding is idempotent. A script whose whole purpose is destroying a
database must not be able to pick the wrong one.

It also now deletes every `data/e2e*` entry rather than four fixed filenames, because
stray `e2e 2.db` … `e2e 6.db` copies accumulated during rapid test iteration. The
`e2e` prefix cannot match `menu-planner.db`.

---

## 2026-08-05 — Dark mode follows the OS; the class variant is gone

**Decision.** `@custom-variant dark (@media (prefers-color-scheme: dark))`, with the
dark tokens in a media query rather than under a `.dark` class.

**Reason.** The class-based variant shadcn ships was dead code: nothing in the app
ever added a `.dark` class, so the entire dark palette never rendered — which is
precisely how its 1.32:1 leftovers text went unnoticed. A household app for two
people needs neither a theme toggle nor the state one would have to persist;
honouring the OS preference is the whole requirement. `color-scheme` is declared in
both themes so native controls and scrollbars follow along.

**Consequence.** Adding a manual toggle later means reintroducing the class variant
alongside the media query. Not needed now, and `e2e/design.spec.ts` asserts the dark
palette actually renders so this cannot silently regress.

---

## 2026-08-05 — Contrast is enforced by a browser test, not an audit

**Decision.** `e2e/design.spec.ts` computes contrast for every element with its own
visible text, in both themes, and fails the suite below AA.

**Reason.** A static audit goes stale the instant a token changes, and all three
contrast defects this milestone fixed were invisible in review. The test measures
what a browser actually paints.

Two things it has to get right, both learned the hard way:

- **Colours must be resolved by painting, not parsing.** Chromium reports computed
  colours as `lab(…)` / `oklab(…)`; the first version required hex and therefore
  examined ZERO elements while reporting zero failures. It now fills one canvas
  pixel and reads it back.
- **Translucent layers must be composited.** Tailwind modifiers such as
  `bg-primary/5` are genuinely semi-transparent; treating them as opaque produced
  absurd ratios like 1.05:1 for perfectly legible text. Every layer up to the first
  opaque ancestor is painted in order, and translucent text colours are composited
  over their own background.

**Consequence.** The audit reports how many elements it examined and the test
asserts that count, so a future selector break cannot restore a vacuous pass.

**Related.** Blanket `opacity` on de-emphasised UI is avoided: it drags text below AA
and hides the element from this audit instead of fixing it. Ticked shopping rows use
colour plus a strike-through.

---

## 2026-08-04 — Calendar arithmetic in the domain, "today" outside it

**Decision.** `domain/dates.ts` does pure UTC arithmetic on `YYYY-MM-DD`
strings. Resolving the current date in `Europe/Kyiv` lives in `src/lib/clock.ts`.

**Reason.** Reading a clock is I/O and would make the domain non-deterministic,
breaking the fixed-seed reproducibility the generator tests rely on. The zone
cannot be ignored either: at 01:00 in Kyiv it is still yesterday in UTC, which
would plan the wrong week and fire reminders a day early.

---

## 2026-08-05 — Per-person calorie bands, summed into the day budget

**Decision.** `users.daily_kcal_target REAL` (SPEC §schema) is replaced by
`users.daily_kcal_min` / `users.daily_kcal_max` (migrations 0002 and 0003). The
generator's daily budget is the SUM of everyone's bands; each person's share of a
planned day is derived back out proportionally to their band midpoint
(`domain/kcal-targets.ts`). Every place a day's calories are shown now says whose
they are — "3080 ккал на двох" — with the per-person split beneath.

**Reason.** The two people in this household hold to 1200 and 1800–2000. A single
household number can express neither the difference nor the fact that one wants a
range and the other a point, and the previous UI showed a household total against a
label that read as one person's target, which made a normal day look like a disaster.
Keeping the sum as the constraint is right because the food comes out of one pot; the
missing piece was saying so.

**Alternatives.** (a) Count the band per person and multiply nowhere — rejected: two
people eating one pot do not eat equal portions when their targets differ by 60%, so
"one serving each" is the wrong model, and it was tried and reverted. (b) Keep one
household band and only relabel it — rejected as the weaker half of the same fix: it
makes the number honest but still cannot say whose day is short.

**Consequence.** `menus.params` keeps storing the resolved sum, so an old menu is
still measured against the band it was planned with. A partially-filled band reads as
a point target rather than as unbounded.

---

## 2026-08-05 — Dish pictures: one column, bytes decide the format

**Decision.** `dishes.image_url TEXT NULL` holds either an `https` link or the
app-served path of an uploaded photo (`/api/dish-images/<digest>.<ext>`). Uploads are
content-addressed, validated by magic bytes in `domain/images.ts`, stored under
`UPLOADS_DIR`, and served by a route handler.

**Reason.** One column because everything downstream only ever needs "where do I
point an `<img>`". Magic-byte validation because the filename extension and the
`Content-Type` header are both supplied by the uploader — trusting either is how an
upload directory starts serving HTML from our own origin. SVG is refused outright: it
is a script container, and no camera produces one.

**Alternatives.** (a) Separate columns for link and upload — rejected, YAGNI: no
caller distinguishes them. (b) Store bytes as a BLOB in SQLite — rejected: it bloats
every backup of a file that is otherwise small, for no gain at this scale.
(c) `next/image` — rejected: it needs every external host whitelisted in
`next.config.ts` ahead of time, which would turn "paste a link" into "paste a link
from a domain the developer already thought of".

**Consequence.** A route handler exists outside the webhook/MCP/cron set SPEC allows,
because serving bytes for an `<img>` is a GET resource and a Server Action cannot be
one. `UPLOADS_DIR` points inside the database volume in Docker, so one directory is
still the whole backup.

---

## 2026-08-05 — Bento mode is a pure slots → slots function

**Decision.** "Dinner = next day's lunch" is `applyBento(slots, dates)` in
`domain/manual.ts`, applied to what is displayed rather than stored as a separate
flag. Derived lunches are locked; the first lunch of the week stays editable. The
source dinner cooks a double portion.

**Reason.** The UI re-applies it after every change, so it must be idempotent —
recomputing `servings` from the per-sitting figure rather than doubling in place is
what stops a Monday dinner cooking for sixteen by Wednesday. Deriving the view rather
than storing it means the grid and the week that gets saved cannot disagree about
which lunch is leftovers.

**Alternatives.** (a) Reuse the generator's `applyLeftovers` — rejected: it *chooses*
what to make leftovers by heuristic (batch-friendly, slow to cook, inside the calorie
band), whereas bento is a fixed rule the person asked for. (b) Lock every lunch
including Monday's — rejected: Monday's source dinner belongs to the previous week's
menu, so the slot would be permanently blank with no way to fill it.

**Consequence.** Manual mode saves every slot locked, so regenerating the week cannot
silently replace a hand-picked dish. Bento in automatic mode saves through the manual
path for the same reason: re-running the generator would undo the restructuring.

---

## 2026-08-05 — The migrator container runs as the app's uid

**Decision.** The `migrator` stage in the Dockerfile creates the `nextjs` user
(uid 1001) and runs as it, matching the `runtime` stage.

**Reason.** Running migrations as root created `/data/menu-planner.db` owned by
`root:root` with mode 644 inside a volume whose directory was `nextjs`-owned. The
unprivileged app could open it for reading — so every page and every preview worked —
but every write failed with `SQLITE_READONLY`, surfacing as a generic "Щось пішло не
так" when saving a menu. A shared volume matches on uid, not username.

**Consequence.** A volume created before this fix still holds a root-owned database
file; the image change cannot repair it, so `README.md` documents the one-off
`chown`. Migrations now fail loudly on such a volume instead of leaving the app
silently read-only.

---

## 2026-08-05 — The "Organic" design system, and three steps darker for AA

**Decision.** The palette, typography and geometry now come from the Organic design
system authored in Claude Design (project `a60793c0`). Its `styles.css` is the source:
cream `#f5ead8` ground, `#ebddc5` surfaces, terracotta `#c67139` accent, olive
`#7a8a5e` second accent, three 100–900 ramps, 8/16/28 px radii with pills for
controls, ink-tinted elevation. Mapped onto this app's existing semantic tokens
(`--primary`, `--muted-foreground`, `--leftover-*`, …) so every component adopted it
without being touched; the ramps are also exposed as `sand-*`, `clay-*`, `olive-*`
for components that need a specific step.

**Reason.** It was designed and requested by the project owner. That directly
reverses SPEC §7, which forbade exactly this combination as the default look of every
AI-generated food app — see the annotation there. The prohibition's reasoning still
holds for a palette an agent picks unprompted; it does not bind a human who picked
one deliberately.

**Three deviations, all one step darker on the same ramp**, because the system's own
choices measure below WCAG AA and this app's e2e suite asserts AA on every text node:

| role | system | measured | used here | measured |
|---|---|---|---|---|
| links, accent text | `accent` `#c67139` | 3.03:1 | `accent-700` | 5.72:1 |
| primary button label | `bg` on `accent` | 3.03:1 | `bg` on `accent-700` | 5.72:1 |
| small uppercase labels | `neutral-600` | 3.61:1 | `neutral-700` | 5.53:1 |

The design doc's own `<style>` block already overrides links to `accent-700`, so this
is the system correcting itself rather than a new opinion. Hue and hierarchy are
unchanged; only lightness moves.

**Alternatives.** (a) Ship the system's values as-is — rejected: the contrast audit is
a measured gate the project already holds, and a 14px button label at 3.03:1 fails it
for sighted users in a bright kitchen, which is the exact reading condition SPEC §7
names. (b) Enlarge button type to reach the large-text threshold (18.66px bold) —
rejected: it would distort the design's type scale to rescue one colour.

**Fonts.** Caprasimo and Figtree ship no Cyrillic at all, so Ukrainian copy set in
them silently falls back to a system font and loses the display voice. The design doc
substitutes Nunito 800 + Manrope and says why; that substitution is followed.

**Dark mode.** The system ships no dark palette — its `styles.css` only gestures at
one. Rather than drop a working, audited feature, dark is derived by inverting the
ground through the sand ramp and flipping every role's lightness, keeping the warm
identity. On a dark ground the accessible accent step runs the other way: `clay-400`,
not `clay-700`.

**Consequence.** `DishImage` no longer returns `null` for a dish without a photo: the
design specifies one placeholder at every size, so a half-photographed catalogue reads
as a grid instead of a broken one. The mobile bottom nav is kept even though the
design shows only a 1280px top bar — the shopping list is used one-handed in a shop
(SPEC §7) and a thumb does not reach the top of a phone.

---

## 2026-08-05 — Telegram delivery: polling by default, not webhook

**Decision.** `TELEGRAM_MODE` (`polling` | `webhook`, default `polling`). In polling mode
the bot fetches its own updates from `instrumentation.ts`, alongside the in-process
scheduler. The webhook route stays for public deployments, and `npm run bot:webhook`
registers it; `npm run bot:doctor` reports what Telegram actually thinks.

**Reason.** The binding never worked, and the failure was silent. Three causes compounded:
`APP_BASE_URL` pointed at `localhost`, so Telegram had nowhere to deliver; nothing ever
called `setWebhook` — the only occurrence in the repo was a curl command in a comment;
and `TELEGRAM_WEBHOOK_SECRET` was unset, so the route answered 503 to every update
anyway. A `/start` typed into the chat produced no reply, no error and no log line,
which is indistinguishable from a wrong code.

A webhook needs Telegram to reach the app over public HTTPS. SPEC §1's deployment target
is a single service on a home machine, which has no public address — so the webhook-only
design could never have worked there. Polling needs no inbound connectivity, no
certificate and no shared secret.

**Alternatives.** (a) Document the curl and a tunnel — rejected: it makes the documented
default a setup that cannot work at home, and leaves the silent failure in place.
(b) Start polling only when `APP_BASE_URL` looks private — rejected: inferring intent
from a URL shape is the kind of cleverness that becomes impossible to debug; an explicit
mode is one line of config.

**Consequence.** Polling clears any registered webhook on start (`deleteWebhook` with
`drop_pending_updates`), because Telegram refuses `getUpdates` while a webhook exists —
so switching modes needs no manual step, and a stale backlog is not replayed against a
fresh process. The bot now runs inside the web process, which the in-process scheduler
had already established as this app's shape.

**Also.** The binding code went from 8 characters to 5 (~33.5M combinations). Safe only
because a code lives 15 minutes, is single-use, and is destroyed on redemption — an
attacker gets one guess per issued code, not unlimited attempts against a standing
secret. `bindChatByCode` now strips everything outside `[A-Z0-9]` rather than only
trimming: the code is read off one screen and typed into another, so it arrives with
stray spaces, dashes and lowercase, none of which change which code was meant.

---

## 2026-08-07 — `AUTH_MODE=passphrase`: shared secret, separate identities

**Decision.** Implement the passphrase mode SPEC §10 describes as one shared
passphrase plus an explicit "who is this" choice, held in an HMAC-signed cookie
(`mp_session`, 90 days). A `src/middleware.ts` gate redirects every unauthenticated
request to `/login`, exempting only the paths that carry their own credentials:
`/api/telegram`, `/api/mcp`, `/api/cron`.

**Reason.** The container is now published on a domain, so "not publicly reachable"
stopped being true and the `dev` fallback stopped being acceptable. The mode had
been a `throw` since M0, which meant every page calling `getCurrentUser` — the dish
card among them — answered 500 rather than asking anyone to log in.

Separating identity from the secret is the half that matters. `getCurrentUserOrFirst`
used to fall back to whoever was first in the `users` table, so the rating form only
ever appeared for that person and the other one was permanently "без оцінки". A
shared passphrase with a per-session identity fixes that without introducing accounts,
which SPEC §0 rules out.

**Alternatives.** (a) A password per person: strictly better at attribution, rejected
because SPEC §10 already decided the shared-passphrase shape and two secrets is two
things to lose for a household of two. (b) Keeping `proxy` mode as the only production
answer: rejected, it requires infrastructure that does not exist here.

**Consequence.** `AUTH_SESSION_SECRET` and `AUTH_PASSPHRASE` are now validated at boot
when the mode is selected, rather than at first request. Signing uses Web Crypto, not
`node:crypto`, because the middleware runs on the Edge runtime and both sides must
share one implementation. Uploaded dish photos sit INSIDE the gate, which is why the
Telegram bot reads those files from disk instead of fetching its own URL.

---

## 2026-08-07 — Cream is the default theme, dark is opt-in

**Decision.** Stop deriving the palette from `prefers-color-scheme`. `<html data-theme>`
is stamped from a `mp_theme` cookie, defaulting to `light`; a toggle in the nav writes
both the attribute and the cookie. Card surfaces moved LIGHTER than the ground
(`#fffaf2` on `#f7ecd9`) instead of darker.

**Reason.** The design is a cream one. Following the OS meant most phones rendered a
palette that had been derived defensively rather than designed, and the app read as
dim even in light mode because every card was the murkiest thing on the page — paper
on a table should not look like a hole in it.

**Alternatives.** (a) Delete the dark palette outright: rejected, it is accessible and
already measured, and a kitchen at night is a real use. (b) Keep following the OS and
merely lighten the dark ramp: rejected, it does not address the actual complaint.

**Consequence.** The cookie is read server-side in the root layout so the first paint
is already correct; `src/lib/theme.ts` therefore stays free of `next/headers`, since
the client toggle imports the cookie name from it.

---

## 2026-08-07 — Saved menus: a table of shapes, not a JSON blob

**Decision.** A kept week lives in `menu_templates` + `menu_template_slots`. Slots are
addressed by an OFFSET from Monday (`day_offset` 0–6) rather than by a date, and
leftovers links are stored as `covered_by_key` = `'<dayOffset>|<mealType>'`.
`menu_template_slots.dish_id` is a real foreign key with `ON DELETE SET NULL`.
Approving a week files a `kind: 'history'` copy automatically; history is capped at
the 12 most recent entries, while a week somebody named and saved is never pruned.

**Reason.** A template is a shape to be applied to some future week, so a stored date
would have to be converted back to an offset on every apply — and a template whose
dates had drifted outside its own week would be unrepresentable but storable. The
foreign key is the other half: a JSON blob would keep pointing at a `dish_id` that no
longer exists, and applying it months later would produce a week referencing rows
that are gone. Nulling the slot instead makes it apply as one empty meal.

**Alternatives.** (a) JSON on `menus` — rejected for the dangling-reference reason
above. (b) Keeping every approved week forever — rejected: the list is something two
people scan, and an unbounded history makes the feature worse the longer it is used.

**Consequence.** `services/menus.ts` and `services/menu-templates.ts` import each
other. This is deliberate and safe: both directions are request-time function calls,
so module initialisation never traverses the cycle. Recording history is keyed on the
`draft -> approved` UPDATE actually affecting a row, so a second press of a still-open
Telegram keyboard files nothing, and it is wrapped in a `catch` — failing to keep a
copy must never fail the approval the person actually asked for.

---

## 2026-08-07 — Telegram gets dish photos as bytes, never as a URL

**Decision.** `src/bot/photos.ts` resolves `dishes.image_url` before sending: a genuine
`https` link is passed to Telegram as a string, an uploaded photo
(`/api/dish-images/<digest>.<ext>`) is read off disk and sent as an `InputFile`, and
anything else degrades to a plain text message. The bot never builds
`APP_BASE_URL + imageUrl`.

**Reason.** Telegram fetches a photo URL from ITS OWN servers. This deployment has no
public address — that is the same fact that forced polling over webhooks — so a URL
pointing back at us cannot be fetched. Since this change it is also behind the
session gate, so the best case would be Telegram rendering a login page as a broken
image.

**Alternatives.** (a) Publish `/api/dish-images` outside the auth gate — rejected:
household photos, and it still needs a public address. (b) Skip the picture whenever
it is an upload — rejected: uploads are the common case, since the pictures come off
a phone.

**Consequence.** A reminder whose photo cannot be sent still arrives as text. Captions
are capped at 1024 characters, so a long reminder sends the photo first and the full
text as its own message rather than truncating the ingredient list — which is the part
being read in the kitchen.
