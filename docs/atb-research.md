# ATB integration — research note

**Question (SPEC §11).** Can the shopping list be turned into an ATB basket, and in
particular — does ATB's online platform run on a third-party e-commerce provider such
as zakaz.ua, "because that changes the whole picture"?

**Verdict: не варто. Not worth building now.**

Investigated 2026-08-05. No ATB code was written; only `MarkdownRetailer` ships in M6.
SPEC §11 says to assume there is no public API until proven otherwise, and nothing
found here disproves it.

---

## What was checked, and what came back

### 1. ATB does not use a third-party platform — the hypothesis fails

ATB launched online ordering in May 2020 on **its own** platform at
`zakaz.atbmarket.com`, with delivery by a partner logistics company. It is **not** part
of the zakaz.ua service, which aggregates Auchan, Metro, Novus, Furshet and others.

This is the load-bearing finding. SPEC §11 hoped ATB might sit on a shared provider,
because one integration against a stable multi-retailer platform would be a very
different proposition from a bespoke one. It does not. There is no third-party
interface to lean on.

### 2. No public consumer API exists

No developer documentation, no API portal, nothing consumer-facing.

The one ATB "API" that is publicly documented is on **EDIN**, a Ukrainian EDI provider:
`wiki.edin.ua/uk/latest/ClientProcesses/ATB/API_schema.html`. Verified its content —
it is **B2B supply-chain document exchange** between suppliers and the retailer: orders,
order confirmations, despatch advice, invoices, receiving acknowledgements. It has no
shopping cart, no product catalogue and no retail prices. It is for companies selling
*to* ATB, not for anyone buying *from* it. Irrelevant here.

Corroborating market signal: freelance listings from **2020** and again from
**December 2023** asking contractors to "find the available API of the Silpo/ATB
networks, or parse the goods". If a usable public API existed, nobody would still be
paying people to look for one three years apart.

### 3. The site's own robots.txt disallows exactly what a basket integration needs

`https://www.atbmarket.com/robots.txt` is served and readable. Under `User-agent: *` it
**allows** catalogue and product pages, and **disallows**:

| Disallowed | Why it matters here |
| --- | --- |
| `/shop/cart*` | the basket itself |
| `/cabinet*`, `/login*`, `/auth*`, `/oidcauth*` | the session a basket needs |
| `/sch*`, `*search*` | matching an ingredient to a product |
| `/all-goods*`, `*sort=*`, `*per-page=*` | bulk enumeration |

So the paths an automated cart-builder would have to use are precisely the paths the
site asks automated clients to stay out of. Catalogue browsing is welcome; basket
manipulation is not.

**Worth being precise about the distinction:** `robots.txt` governs *automated*
clients. A search **deeplink that a person taps** is not crawling, so shipping such a
link breaks no rule. Building software that drives cart and auth endpoints is a
different thing, and that is what is being declined.

### 4. Bot protection is already active

`https://www.atbmarket.com/` and `https://www.atbmarket.com/sitemap.xml` both returned
**HTTP 403** to a plain non-browser request, while `robots.txt` returned 200. The site
distinguishes browsers from other clients and blocks the latter.

This is the practical kicker. It means even the "just scrape it" path starts by
defeating bot protection, and continues doing so every time that protection is tuned —
exactly the fragility SPEC §11 predicts, except it is not a future risk, it is the
current state. It also means the product-URL and search-URL formats could not be
verified, so no ATB URL template is hardcoded anywhere in this repo.

---

## The two paths SPEC §11 named, assessed

**Reverse-engineer the mobile API.** Undocumented, unversioned, and free to change
without notice. Would need re-doing after any app release, and likely conflicts with
the app's terms. Cost is unbounded; the benefit is saving a few minutes of typing once
a week.

**Headless browser (Playwright).** Would have to get past active bot protection, hold a
logged-in session, and survive every redesign — while driving the endpoints
`robots.txt` disallows. SPEC §11 already calls this a grey zone with respect to terms of
use, and the 403s confirm the operator's position rather than leaving it ambiguous.

Both fail the same test: high, recurring, fragile cost against a small, bounded saving.

---

## What ships instead

`MarkdownRetailer` — the shopping list grouped by shop section, quantities rounded to
real pack sizes, with an optional tap-through search link per item. SPEC §11 calls this
"90% of the practical benefit, and it will never break", and that assessment holds:
it has no external dependency, so there is nothing to break.

The `Retailer` interface exists so a future implementation is a drop-in, and
`src/architecture.test.ts` already forbids `src/retailers/**` from reaching the
database — any integration stays behind the interface and cannot leak into the domain.

---

## Revisit when

- ATB publishes a consumer API, or
- ATB moves onto a third-party platform (zakaz.ua or similar) that has one, or
- the weekly typing genuinely becomes the bottleneck — which it is not, since
  copy-as-text already pastes the whole list into any messenger.

Re-checking is cheap: fetch `robots.txt`, look for developer docs, and see whether
`zakaz.atbmarket.com` still serves its own storefront.

---

## Sources

- [Доставка продуктів додому: АТБ, Фора, Zakaz.ua](https://bankchart.com.ua/money/men/statti/dostavka_produktiv_dodomu_zakaz_ua_fora_atb)
- [Как покупать в «АТБ» онлайн: подробно о новом интернет-супермаркете](https://interfax.com.ua/news/press-release/717195.html)
- [«АТБ-маркет» открыл в тестовом режиме интернет-магазин — RetailersUA](https://retailers.ua/news/menedjment/10306-atb-market-otkryil-v-testovom-rejime-internet-magazin-on-rabotaet-v-dnepre-i-oblasti-zabrat-zakaz-mojno-tolko-v-magazinah-seti)
- [АТБ-Маркет — офіційний сайт](https://www.atbmarket.com/ru)
- [Робота з АТБ через API — EDIN documentation](https://wiki.edin.ua/uk/latest/ClientProcesses/ATB/API_schema.html)
- [Freelance listing, Dec 2023: "Search for the available API of the Silpo/ATB network or parsing goods"](https://freelancehunt.com/en/project/poisk-dostupnyih-api-seti-silpo-atb-ili/1314229.html)
- [Freelance listing, Apr 2020: same request](https://freelancehunt.com/en/project/poisk-dostupnyih-api-seti-silpo-atb-ili/663388.html)
- `https://www.atbmarket.com/robots.txt` — fetched 2026-08-05, HTTP 200
- `https://www.atbmarket.com/` and `/sitemap.xml` — fetched 2026-08-05, HTTP 403
