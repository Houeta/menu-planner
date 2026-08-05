# M6 — Retailer

**Goal (SPEC §13).** `MarkdownRetailer`, plus the ATB research written up in
`docs/atb-research.md`. Implementation **only** on a positive finding.

## Order of work, and why it matters

SPEC §11 is unusually prescriptive here: the research comes first, produces a document
with a verdict, and only then does any code get written. So the investigation happened
before a line of ATB code was considered.

**Finding: не варто.** Full evidence in `docs/atb-research.md`. In short:

1. **The hypothesis SPEC §11 raised fails.** ATB runs its own platform at
   `zakaz.atbmarket.com` — it is *not* on zakaz.ua. There is no shared multi-retailer
   interface to integrate against, which is exactly the case SPEC hoped for.
2. **No public consumer API.** The only documented ATB API is EDIN's B2B supplier EDI
   (orders, invoices, despatch advice) — no cart, no catalogue, no retail prices.
3. **`robots.txt` disallows `/shop/cart*`, `/cabinet*`, `/auth*`, `/sch*`, `*search*`**
   — precisely the paths a cart-builder needs — while allowing catalogue pages.
4. **Bot protection is already live:** the homepage and sitemap return **403** to a
   non-browser client, while `robots.txt` returns 200.

So no ATB code. The `Retailer` interface still ships, so a future decision is a
drop-in rather than a refactor.

## Scope

- `retailers/types.ts` — SPEC §11's `ShoppingItem`, `CartResult` and `Retailer`, plus
  `toShoppingItems` to cross the boundary from the domain shopping list.
- `retailers/markdown.ts` — the list grouped in store-walk order, quantities rounded to
  real packs, tickable checkboxes, and an optional per-item search link.
- `retailers/index.ts` — a registry, so adding an integration is a registration.
- `retailers/markdown.test.ts` — formatting is pure, so it is cheap to pin down.
- The shopping page gains a second copy option that uses the retailer.

### Two decisions worth noting

**Only the "buy" section crosses the boundary.** Pantry staples are things to check at
home; putting them in a basket would buy salt every week (SPEC §6).

**No supermarket URL is hardcoded.** ATB serves 403 to non-browser clients, so its
search URL format could not be verified — and shipping an unverified deeplink means
links that quietly 404 while someone is standing in a shop. The template is a
constructor option defaulting to a plain web search; a real one can be supplied once
confirmed in a browser.

## Out of scope

Any ATB implementation, per the finding above. Price tracking and basket history are
excluded by SPEC §0 regardless.

## Acceptance — measured

- [x] `docs/atb-research.md` exists with the verdict **не варто** and its evidence,
      every claim traceable to something actually observed, with URLs
- [x] `MarkdownRetailer` produces a store-walk-ordered, tickable list with pack counts —
      14 unit tests, including that an item with an unrecognised category still appears
      (silently losing a line from a shopping list is the worst failure available here)
- [x] `src/retailers/**` cannot reach the database — already asserted by
      `src/architecture.test.ts`, which listed `retailers` before the directory existed
- [x] Reachable from the shopping page: two copy options, «Як текст» (plain, identical
      to what the bot sends) and «З посиланнями» (the retailer markdown). Verified in the
      served payload: `- [ ]` checkboxes, search links, and the week heading
- [x] 277 unit tests, 27 E2E, typecheck and build clean

## Risks

- **A research note that reads as authoritative but was guessed.** Mitigated by
  recording only what was actually observed — HTTP status codes, `robots.txt` rules,
  page contents — each with its URL, and by marking what could not be verified as
  unverified.
- **The finding going stale.** Re-checking is cheap and the note says how.
