# M4 — MCP server

**Goal (SPEC §13).** `/mcp` exposes the §8 tools; error semantics carry
suggestions; `skills/menu-planner/SKILL.md` documents the naming conventions.

*Done when:* "read the skill and add a dish from this recipe" works in one turn
without creating duplicate ingredients, and trying to create `томати` when
`помідори свіжі` exists returns suggestions rather than a new row.

## The point of this milestone

The MCP channel is meant to be the most convenient way to manage the catalogue,
which makes it the most likely way to wreck it. SPEC §8 is explicit: validation and
deduplication live in `services/`, not in a tool description or a prompt. So this
layer contains **no rules** — it renames fields between the snake_case tool API and
the camelCase domain, and it passes structured errors through unchanged.

If a rule ever appears here, the browser form and the AI channel will disagree about
what a valid dish is, and the AI channel is the one that keeps going.

## Transport

`WebStandardStreamableHTTPServerTransport` from the SDK: it takes a `Request` and
returns a `Response`, which is exactly what a Next route handler is. The
Node-oriented `StreamableHTTPServerTransport` would need an adapter for
`IncomingMessage`/`ServerResponse` that App Router does not have.

**Stateless** — `sessionIdGenerator` omitted, `enableJsonResponse: true`. A fresh
server and transport per request. Sessions would buy resumable streams, which a
tool-only server for two people does not need, and would add state to something
that currently has none.

Auth is a bearer token compared in constant time, per SPEC §10: the MCP endpoint
uses its own token rather than a session.

## Tools (SPEC §8)

`list_ingredients`, `get_ingredient`, `create_ingredient`, `add_ingredient_alias`,
`merge_ingredients`, `list_dishes`, `get_dish`, `create_dish`, `update_dish`,
`rate_dish`, `generate_menu`, `get_menu`, `replace_slot`, `get_shopping_list`.

Conventions:

- **Names, not ids, wherever a human would use a name.** A model writes `Борщ`, not
  `dish_id: 7`. Ids appear only where SPEC uses them (`menu_id`).
- **snake_case in and out.** SPEC §8 specifies snake_case parameters, and the error
  payload in the spec is snake_case too, so responses match rather than mixing
  conventions at the boundary.
- **Compact outputs.** Enough for the model to act, not a database dump.

### `parse_recipe` is deliberately not implemented

SPEC §8 marks it optional. It would have the server fetch an arbitrary URL, which is
a server-side request forgery surface added to an app that otherwise makes no
outbound requests — and it buys nothing here, because the client calling these tools
can already read the page itself and then call `create_dish`. The M4 acceptance
criterion ("read the skill and add a dish from this recipe") is satisfied without
it. Recorded in DECISIONS.md.

## Error semantics — the part that matters

`services/errors.ts` already produces the exact shape SPEC §8 specifies. Tools
return it verbatim as JSON with `isError: true`, so a model gets:

```json
{
  "error": "unknown_ingredients",
  "unresolved": [
    { "input": "томати",
      "suggestions": [{ "name": "помідори свіжі", "confidence": 0.82 }] }
  ],
  "hint": "Виберіть існуючий інгредієнт, додайте аліас через add_ingredient_alias, або створіть новий з confirm_new: true"
}
```

One change to the service layer: `DuplicateIngredientError` now carries
`suggestions` as well as the exact match. With the seed catalogue `томати` is an
alias of `помідори свіжі`, so the acceptance case hits the exact-duplicate path, and
that path should still hand back candidates rather than only saying "taken".

## Tests

SPEC §12 excludes MCP wrappers from unit testing — they are thin over a tested
domain. But the acceptance criteria are behavioural, so they get checked over real
HTTP against the running server: `initialize`, `tools/list`, the `томати` refusal,
and a full `create_dish` that resolves aliases.

## Acceptance — measured

Verified over real HTTP, and locked in by `e2e/mcp.spec.ts` (8 tests):

- [x] Bearer auth: missing and wrong tokens both get 401; an unconfigured token
      gets 503 rather than serving the catalogue open
- [x] `initialize` and `tools/list` work, and all 14 SPEC §8 tools are advertised
- [x] **Creating `томати` while `помідори свіжі` exists is refused with
      suggestions**, not a new row:

      ```json
      { "error": "duplicate_ingredient",
        "existing": { "id": 6, "name": "помідори свіжі" },
        "suggestions": [
          { "name": "помідори свіжі", "confidence": 1 },
          { "name": "помідори консервовані", "confidence": 0.85 },
          { "name": "томатна паста", "confidence": 0.85 }],
        "hint": "Використайте наявний інгредієнт або додайте аліас через add_ingredient_alias" }
      ```

- [x] **A dish is created in ONE call from names a person would type**, every alias
      resolved: `яйця`→`яйце куряче`, `томати в соку`→`помідори консервовані`,
      `болгарський перець`→`перець солодкий`, `цибуля`→`цибуля ріпчаста`,
      `оливкова олія`→`олія оливкова`. Calories computed at 427/serving.
- [x] **No duplicate ingredients created**: the catalogue stayed at 82 rows across
      every one of these calls, including the refused ones
- [x] An unresolvable name aborts the whole dish and returns `unknown_ingredients`
      with a hint; the dish provably does not exist afterwards
- [x] Two lines resolving to one ingredient are refused as
      `duplicate_dish_ingredient`, naming both inputs
- [x] `generate_menu` returns a 21-slot draft and `get_shopping_list` reads it

## Risks

- **A tool that writes without resolving first.** `create_dish` must resolve every
  ingredient name before touching the database; `services/dishes.ts` already
  guarantees it, and the tool must not add a path around it.
- **Token in logs.** The bearer token must never be echoed in an error message.
- **Zod version skew.** The SDK ships `zod-compat`; the project is on Zod 4. If tool
  input schemas misbehave, that is the first place to look.
