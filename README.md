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

The SQLite file lives on the `menu-planner-data` volume at
`/data/menu-planner.db`.

## Scripts

| Command | Purpose |
| --- | --- |
| `npm run dev` | Development server |
| `npm run build` / `start` | Production build and server |
| `npm test` | Vitest domain suite |
| `npm run test:coverage` | Domain coverage report |
| `npm run test:e2e` | Playwright smoke run |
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

## Configuration

Every setting is an environment variable; see [`.env.example`](.env.example) for
the full list with comments. Authentication follows SPEC §10: trust a reverse
proxy header in production (`AUTH_MODE=proxy`), a shared passphrase if there is
no proxy, or `AUTH_MODE=dev` with `DEV_USER` locally. The MCP endpoint and the
Telegram webhook use their own bearer tokens rather than sessions.

Never commit `.env`, the bot token, or the MCP and cron bearer tokens.

## Milestones

| Milestone | Scope |
| --- | --- |
| M0 | Scaffold: schema, migrations, Docker, tooling |
| M1 | Catalogue: ingredients and dishes, fuzzy autocomplete, seed data |
| M2 | Menu generator and shopping list |
| M3 | Design pass on the week grid and shopping list |
| M4 | MCP server and the ingredient-naming skill |
| M5 | Telegram bot: approval flow and reminders |
| M6 | Retailer abstraction and the ATB research note |
