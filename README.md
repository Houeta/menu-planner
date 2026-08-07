# Menu Planner

Weekly menu planner and shopping-list generator for a two-person household.
Ukrainian UI, Telegram approval flow, and an MCP server so the catalogue can be
managed by Claude.

The authoritative requirements live in [`docs/SPEC.md`](docs/SPEC.md).
Architecture decisions taken outside the spec are recorded in
[`docs/DECISIONS.md`](docs/DECISIONS.md).

> Code, comments and commit messages are English. The user interface and bot
> messages are Ukrainian.

## Stack

| Layer | Choice |
| --- | --- |
| Runtime | Node.js 22 LTS (Docker), Node 22+ locally |
| Web | Next.js 16 (App Router), React 19, TypeScript 6 strict |
| Styling | Tailwind CSS v4 (CSS-first tokens) + shadcn/ui + Radix |
| ORM / DB | Drizzle ORM + SQLite via `@libsql/client` |
| Validation | Zod 4 — one schema shared by web, MCP and bot |
| MCP | `@modelcontextprotocol/sdk`, Streamable HTTP |
| Telegram | grammY, webhook mode |
| Tests | Vitest (domain), Playwright (smoke) |

## Quick start

```bash
cp .env.example .env      # then set DEV_USER to your name
npm install
npm run db:migrate        # create the SQLite schema
npm run db:seed           # load the starter catalogue
npm run dev               # http://localhost:3000
```

## Docker

```bash
docker compose up --build          # migrates, then starts the app on :3000
docker compose run --rm seed       # load the starter catalogue (one-shot)
```

Migrations run in a dedicated one-shot `migrate` container that the `app`
service waits on, so applying the schema stays an explicit step — the web
process never migrates at boot.

The `menu-planner-data` volume holds everything the household owns: the SQLite
file at `/data/menu-planner.db` and uploaded dish photos under `/data/uploads`.
One directory to back up.

### Repairing a volume created before August 2026

The `migrate` container used to run as root, which left `menu-planner.db` owned
by `root` inside a volume the unprivileged app process could only read. The
symptom was specific and misleading: every page and every menu preview worked,
but saving a menu failed with "Щось пішло не так" — reads succeed on a
`SQLITE_READONLY` database, writes do not.

The image now runs migrations as the same uid as the app, so new deployments are
correct. An existing volume needs its ownership fixed once:

```bash
docker compose down
docker run --rm -u 0 -v menu-planner_menu-planner-data:/data alpine \
  chown -R 1001:1001 /data
docker compose up -d
```

Without this, `docker compose up` now fails at the `migrate` step rather than
starting an app that cannot write — loud is better than silently read-only.

## Scripts

| Command | Purpose |
| --- | --- |
| `npm run dev` | Development server |
| `npm run build` / `start` | Production build and server |
| `npm test` | Vitest domain suite |
| `npm run test:coverage` | Domain coverage report |
| `npm run test:e2e` | Playwright smoke run (resets `data/e2e.db` first) |
| `npm run typecheck` | `tsc --noEmit` |
| `npm run db:generate` | Generate a migration from `src/db/schema.ts` |
| `npm run db:migrate` | Apply pending migrations |
| `npm run db:seed` | Load the seed catalogue |
| `npm run db:studio` | Drizzle Studio |

## Architecture

```
src/
  domain/      pure TypeScript — units, kcal, generator, shopping list
  db/          Drizzle schema, migrations, seed data
  schemas/     Zod schemas shared by every entry point
  services/    the ONLY entry point to business logic
  app/         Next.js App Router (UI + route handlers)
  mcp/         MCP server — thin wrapper over services/
  bot/         Telegram — thin wrapper over services/
  retailers/   Retailer abstraction (markdown implementation)
  lib/         env, clock, presentation helpers
```

Two boundaries are enforced by `src/architecture.test.ts` — it runs as part of
`npm test`, resolves every relative and `@/` import to a real path, and fails the
suite on a violation. They must not be worked around:

1. **`src/domain/` is pure.** No `next`, `react`, `drizzle-orm`, `grammy`,
   `zod`, and no imports from outer layers. It is plain functions over plain
   data, so it can be tested without a harness and ported without a rewrite.
2. **`src/services/` is the application API.** Web, MCP and Telegram are three
   equal clients of it. None of them talks to the database or holds business
   logic — a dish added by Claude over MCP must pass exactly the same ingredient
   validation as the browser form.

### Why ingredient normalisation gets this much attention

If `цибуля`, `лук` and `цибуля ріпчаста` become three rows, the generator can no
longer find ingredient overlap between dishes and the shopping list stops being
useful. So:

- String similarity handles spelling and inflection (`помідор` →
  `помідори свіжі`).
- Aliases handle synonymy, which no string metric can reach (`лук` →
  `цибуля ріпчаста`).
- Creating a near-duplicate requires an explicit `confirm_new`.
- Ingredients in use are never deleted, only merged.

### Calories are approximate

Per-serving kcal is derived from ingredients, never stored (the one exception is
`kcal_override`). An unknown `kcal_per_100` is reported as unknown and never
substituted with zero — a silent zero would let the generator build a week that
only looks within budget.

## MCP server

The catalogue can be managed by Claude over MCP. Set `MCP_BEARER_TOKEN` in `.env`
(`openssl rand -hex 32`), then point a client at `POST /api/mcp` with
`Authorization: Bearer <token>`. Streamable HTTP, stateless.

Fourteen tools cover ingredients, dishes, ratings, menus and the shopping list. They
take **names**, not ids — a model writes `Борщ`, not `dish_id: 7`.

Point Claude at [`skills/menu-planner/SKILL.md`](skills/menu-planner/SKILL.md) first.
It carries the conventions the server cannot enforce: how to name Ukrainian
ingredients, which `base_unit` to choose, where calorie figures come from, and the
order of calls when adding a dish.

The important property is what happens when a call is wrong. Trying to create
`томати` when `помідори свіжі` already exists is refused with scored suggestions and
a hint, so a model corrects itself in one turn instead of adding a second tomato:

```json
{ "error": "duplicate_ingredient",
  "existing": { "id": 6, "name": "помідори свіжі" },
  "suggestions": [{ "name": "помідори свіжі", "confidence": 1 }],
  "hint": "Використайте наявний інгредієнт або додайте аліас через add_ingredient_alias" }
```

Those rules live in `src/services/`, never in a tool description — a dish added over
MCP passes exactly the same validation as one added in the browser.

## Telegram bot

Set `TELEGRAM_BOT_TOKEN` and `TELEGRAM_WEBHOOK_SECRET`, then register the webhook:

```bash
curl "https://api.telegram.org/bot<TOKEN>/setWebhook" \
  -d "url=<APP_BASE_URL>/api/telegram/webhook" \
  -d "secret_token=<TELEGRAM_WEBHOOK_SECRET>"
```

Take a one-time code from `/settings` and send the bot `/start <code>` to bind a chat.
Commands: `/today`, `/menu`, `/shopping`, `/rate`.

The point of the bot is that the week gets **approved** from the chat. On the configured
evening it generates next week as a draft, sends it to both people with
`✅ Підходить · 🔄 Інший варіант · ✏️ Замінити страву`, and once
`REQUIRED_APPROVALS` confirmations arrive it marks the menu approved and sends the
shopping-list link. If confirmations are still missing the next day, it nudges once.

Meal reminders follow each person's own times from `/settings`. A meal covered by
leftovers says so — reheat, nothing to cook. The evening before, anything with
`prep_ahead_hours` gets a "soak it now" reminder, which is the detail that breaks a plan
more often than any other.

### Scheduling

Every decision is made by one tick, driven either way:

- `CRON_MODE=in-process` — `node-cron` fires every minute inside the app
- `CRON_MODE=external` — something POSTs `/api/cron/tick` every minute with
  `CRON_BEARER_TOKEN`; more robust across restarts, since a down process misses its own
  timers silently

Both call the same code, so they cannot drift apart. That is also why the schedule is
expressed as times of day (`SCHEDULE_WEEKLY_PLAN_AT=18:00`) rather than cron
expressions — the tick evaluates it, and it should not need a cron parser to do so.

Reminder timing compares `HH:MM` strings already converted to `APP_TIMEZONE`, never
date arithmetic, so daylight-saving transitions cannot shift a reminder.

## Configuration

Every setting is an environment variable; see [`.env.example`](.env.example) for
the full list with comments.

### Authentication

Three modes, per SPEC §10:

| `AUTH_MODE` | Identity comes from | Use it when |
| --- | --- | --- |
| `proxy` | the `AUTH_PROXY_HEADER` set by oauth2-proxy, Authelia or similar | something already authenticates in front of the app |
| `passphrase` | `/login`: pick who you are, then type the shared `AUTH_PASSPHRASE` | the container is published on a domain with nothing in front of it |
| `dev` | `DEV_USER`, or the first seeded user | local development only |

`passphrase` needs both `AUTH_PASSPHRASE` and `AUTH_SESSION_SECRET`
(`openssl rand -hex 32`); the app refuses to start without them rather than
serving a form nobody can satisfy. The session is an HMAC-signed cookie valid for
90 days, and `src/middleware.ts` redirects every unauthenticated request to
`/login` — including uploaded dish photos, which is why the Telegram bot reads
those files from disk instead of fetching its own URL.

Choosing an identity is not ceremony: ratings and menu approvals are attributed to
whoever is signed in, so the two people have to be distinguishable even though the
secret is shared.

The MCP endpoint, the Telegram webhook and the cron tick carry their own bearer
tokens rather than sessions, and the middleware exempts their paths.

Never commit `.env`, the bot token, the session secret, or the MCP and cron bearer
tokens.

## Milestones

| Milestone | Scope | Status |
| --- | --- | --- |
| M0 | Scaffold: schema, migrations, Docker, tooling | done |
| M1 | Catalogue: ingredients and dishes, fuzzy autocomplete, seed data | done |
| M2 | Menu generator and shopping list | done |
| M3 | Design pass on the week grid and shopping list | done |
| M4 | MCP server and the ingredient-naming skill | done |
| M5 | Telegram bot: approval flow and reminders | done |
| M6 | Retailer abstraction and the ATB research note | done |

The generator is a greedy fill with a weighted random pick and a repair pass, not
a solver. Its most valuable component after ratings is ingredient overlap: on the
seed catalogue, enabling it cuts the number of distinct ingredients in a week from
37.6 to 32.4 — a shorter shopping list and less waste, measured over 60 seeds.

Leftovers are treated as a first-class outcome rather than a nicety. Cooking one
pot of soup on Monday for six servings and covering Tuesday and Wednesday lunch
saves more real kitchen time than everything else in the application combined, so
those slots get their own visual treatment and never appear on the shopping list
twice.
