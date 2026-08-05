# M3 — Design

**Goal (SPEC §13).** The home screen and the shopping list look like a product
rather than an admin panel; 375px with no horizontal scroll; keyboard focus
visible; `prefers-reduced-motion` honoured.

This is the right moment for it: SPEC §13 deliberately puts polish *after* the
flow works on real data, and after M2 it does.

## Note on Claude Design

SPEC §7 describes designing `/` and `/menu/[id]/shopping` through Claude Design and
extracting tokens from the result. That tool is not available here, so the design
work is done directly against the §7 brief — which is the actual requirement; the
tool was a means. Every constraint in the brief is treated as binding.

## The brief, restated as decisions

**Forbidden, and avoided.** No cream `#F4F1EA` + contrast serif + terracotta
`#D97757` — the brief calls it the default of every AI-generated food app. No food
photography (there are no photos; dishes are text). No `01 / 02 / 03` numbered
markers — weekdays already carry their own names and order.

**Palette.** A fresh-market green with a citrus-zest accent, and a separate ember
family for leftovers. Chosen in M0, refined here. Market/kitchen world, nothing
warm-clay.

**Typefaces.** Unbounded (display) + Manrope (body), both with complete Cyrillic
including `і ї є ґ`. Verified by the build succeeding with the `cyrillic` subset
requested.

**Signature element: the calorie band meter.** A three-zone track showing where a
day's total sits between `dailyKcalMin` and `dailyKcalMax`. It is the one piece of
ornament-free signature in the design because it answers a question the numbers
alone do not: not "how many calories" but "is this day in range". Being under the
band is shown as neutral information, not an error — undereating on one day is not
a failure state the app should scold anyone about.

**Leftovers get their own treatment, made into a chain.** SPEC §5 calls the
leftovers pass the single biggest real-world saving in the app, and §7 requires the
state to read differently at a glance. So the source slot carries a solid ember
rule and says how many meals it covers, and each covered slot carries a dashed
ember rule and points back at the day it came from. The relationship becomes
visible instead of implied.

## Accessibility, measured not asserted

Contrast was computed from the `oklch` tokens (oklch → linear sRGB → relative
luminance) rather than eyeballed. That found two real defects:

1. **Dark-mode leftovers text was at 1.32:1** — effectively invisible. The
   light-mode relationship had been copied without flipping lightness, so dark text
   sat on a dark surface. This is the app's signature state, in half its themes.
2. **`--input` shared the soft decorative `--border` value at 1.27:1.** Fine for a
   divider, but form fields and checkboxes are UI component boundaries and need
   3:1 under WCAG 1.4.11.

`--border` stays soft and is documented as decorative only; a separate, stronger
token is used for anything a person has to aim at.

## Scope

1. Token pass in `globals.css`: fix the two defects, add the meter tokens, add a
   type scale, make all numerals tabular so columns line up.
2. `kcal-meter.tsx` — the signature element.
3. Redesign `/` and `/menu/[id]/shopping`; these two define the system.
4. Bring `/dishes`, `/dishes/[id]`, `/dishes/new`, `/ingredients`, `/menu/new` to
   the same system.
5. `e2e/design.spec.ts` asserting the acceptance criteria in a real browser.

## Out of scope

MCP (M4), Telegram (M5), retailers (M6). No new functionality — this milestone
changes how things look and how reachable they are, not what they do.

## Acceptance — measured

All asserted by `e2e/design.spec.ts`, 14 tests, green twice in a row:

- [x] 375px: no horizontal scroll on `/`, `/dishes`, `/dishes/new`, `/ingredients`,
      `/menu/new` or the shopping list
- [x] Keyboard focus produces a visible outline or ring
- [x] `prefers-reduced-motion: reduce` leaves zero elements with a transition or
      animation longer than 50ms
- [x] Tap targets in the nav and page headers are ≥ 44px tall
- [x] Contrast: every element with its own visible text clears AA in BOTH themes
- [x] The dark palette provably renders — asserted separately, because otherwise
      the dark tests would silently re-run the light theme

### Three defects the measurement found

1. **Dark-mode leftovers text at 1.32:1.** The light relationship had been copied
   without flipping lightness, so dark text sat on a dark surface. The app's
   signature state, invisible in half its themes.
2. **`--input` at 1.27:1**, shared with the decorative `--border`. Fields and
   checkboxes are UI component boundaries needing 3:1 (WCAG 1.4.11).
3. **The `—` empty-slot placeholder at 2.87:1**, and meaningless to a screen
   reader. Replaced with «не заплановано» at full contrast. It only appeared when
   the generator left a slot unfilled, so it surfaced intermittently — a reminder
   that data-dependent UI states hide accessibility bugs.

The audit itself needed two fixes before it was trustworthy: it initially examined
**zero** elements (Chromium reports wide-gamut colours as `lab()`/`oklab()`, which
the string parser rejected), and then reported false failures because it treated
Tailwind opacity modifiers like `bg-primary/5` as opaque. It now paints pixels and
composites translucent layers through the browser. A guard asserts it examined a
meaningful number of elements, because that first version passed while measuring
nothing.

## Risks

- **Contrast regressions are invisible in review.** Hence a browser test that
  samples computed colours and computes ratios, rather than a static audit that
  goes stale the moment a token changes.
- **The meter could mislead.** A day whose calories are partly unknown has a total
  that is a lower bound; the meter must not present that as a confident position in
  the band.
- **Sticky elements versus small viewports.** A sticky shopping-list header plus the
  fixed bottom nav can eat a 375×667 screen. Both are measured in the test.
