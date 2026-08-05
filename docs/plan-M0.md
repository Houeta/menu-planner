# M0 — Scaffold

**Goal (SPEC §13).** `docker compose up` yields a working application against an
empty database, and `npm test` passes.

## Scope

1. **Tooling.** `package.json`, TypeScript 6 strict (`noUncheckedIndexedAccess`,
   `noUnusedLocals`, `verbatimModuleSyntax`), Vitest, Playwright, Drizzle Kit.
2. **Layer enforcement.** `src/architecture.test.ts`: `src/domain/` may not
   import framework packages, Node builtins or outer layers; `app/`, `mcp/`,
   `bot/`, `components/`, `retailers/` may not import `src/db/*`.

   This was meant to be an ESLint flat config, but config writes are blocked in
   this environment — see DECISIONS.md. When that is lifted, the intended
   ruleset is: `eslint-config-next` + `next/typescript`, plus `eqeqeq`,
   `no-var`, `prefer-const`, `object-shorthand`,
   `no-console` (allow `warn`/`error`),
   `@typescript-eslint/no-explicit-any`,
   `@typescript-eslint/consistent-type-imports`, and `no-restricted-imports`
   zones mirroring the assertions in `src/architecture.test.ts`.
3. **Database.** Drizzle schema mirroring SPEC §3 column for column, generated
   migration, `getDb()` with `PRAGMA foreign_keys = ON`.
4. **Domain seed modules.** `types.ts`, `units.ts`, `kcal.ts`, `fuzzy.ts`,
   `dates.ts`, `random.ts` — the pure core M1 and M2 build on.
5. **Styling shell.** Tailwind v4 CSS-first tokens, the Unbounded + Manrope
   Cyrillic pair, `prefers-reduced-motion` and visible focus from the start.
6. **Packaging.** Multi-stage Dockerfile (`runtime` + `migrator`),
   `docker-compose.yml` with an explicit migration step, `.env.example`.
7. **Docs.** `README.md`, `docs/DECISIONS.md`.

## Out of scope

No CRUD, no generator, no MCP, no bot, no seed catalogue — those are M1 and
later. The home page is a placeholder that states as much rather than pretending
to be the week grid.

## Order of work

1. Config and dependency install.
2. Domain core modules (no I/O, so they can be written before the schema).
3. Drizzle schema → `npm run db:generate` → commit the migration.
4. App shell: layout, tokens, placeholder home page.
5. Docker and compose.
6. Verify: `typecheck`, `lint`, `test`, `build`, `docker compose config`.

## Acceptance

- [x] `npm run typecheck` clean
- [x] `npm test` green — 113 domain tests plus the boundary assertions
- [x] `npm run build` succeeds, which also proves the Unbounded and Manrope
      Cyrillic subsets resolve
- [x] `npm run db:migrate` creates all 11 SPEC §3 tables and their indexes on an
      empty file
- [x] `docker compose config` validates
- [x] `docker compose up -d` builds and runs end to end: migrations apply, the app
      serves on :3000, and `docker compose run --rm seed` loads the catalogue.
      Required pinning npm 11 in the `deps` stage — see DECISIONS.md.
- [ ] `npm run lint` — not available; boundaries are asserted by
      `src/architecture.test.ts` instead (see DECISIONS.md)

## Risks

- **Tailwind v4 has no JS config.** Tokens move to `globals.css`; noted in
  DECISIONS.md so the M3 design pass knows where to look.
- **Cyrillic font coverage.** Unbounded and Manrope are both requested with the
  `cyrillic` subset; the build fails loudly if a subset is unavailable, which is
  the desired outcome — SPEC §7 requires verifying coverage before committing to
  a face.
- **libSQL native bindings.** Listed in `serverExternalPackages` so Next does
  not try to bundle them.
