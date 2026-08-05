# M5 — Telegram

**Goal (SPEC §13).** The full cycle runs without opening a browser: Sunday → menu in
the chat → both people confirm → shopping list. Daily reminders arrive at the right
time in `Europe/Kyiv`.

## Why the approve flow is the point

SPEC §9 is explicit that the bot must be more than a notifier. Planning does not get
done because it requires going somewhere and doing it; if the week can be approved
from a chat message, that friction disappears. Everything else here is secondary to
that flow working.

## Scope

### 1. `domain/reminders.ts` — pure scheduling decisions

Which reminders are due at a given wall-clock time. Pure, and therefore unit-tested,
because this is where timezone bugs hide.

The key design decision: the function compares `'HH:MM'` **strings** that the caller
has already converted to `Europe/Kyiv`. It never touches a `Date`. That is what makes
daylight-saving correct by construction — there is no arithmetic to get wrong when
the clocks move on the last Sunday in March.

### 2. One tick, two triggers

SPEC §9 asks for both an in-process scheduler and an external one behind an env flag.
Rather than duplicating the schedule in cron expressions AND in code, **all** time
matching happens in one `runTick(now)`:

- in-process (`CRON_MODE=in-process`): `node-cron` runs `* * * * *` in the app
  timezone and calls `runTick`
- external (`CRON_MODE=external`): a CronJob POSTs `/api/cron/tick` every minute with
  a bearer token, and that calls the same `runTick`

Both paths therefore behave identically, which the two-implementation alternative
could not promise.

**Consequence:** `CRON_WEEKLY_PLAN` and `CRON_PREP_AHEAD` change from cron expressions
to plain times (`SCHEDULE_WEEKLY_PLAN_AT=18:00`, `SCHEDULE_PREP_AHEAD_AT=21:00`) plus
a weekday. A cron expression cannot be evaluated by the tick without reimplementing a
cron parser.

### 3. The 24-hour approval nudge, without new state

SPEC §9: "if there are not both confirmations after 24 hours, remind once." Storing a
"nudged" flag means a new column and a new way to be wrong. Instead: the nudge fires
on the **day after** the plan, at the same time, if next week's menu is still `draft`.
Same effect, one rule, no state.

### 4. Chat binding

`/start <code>` with a one-time code from `/settings`. This needs storage, so it is a
schema change: `users.telegram_link_code` and `users.telegram_link_code_expires_at`,
with a new Drizzle migration (SPEC §14 — an applied migration is never edited).

A code is single-use and expires. Binding is how a chat id is trusted at all, so it
must not be guessable or reusable.

### 5. Bot (`src/bot/`)

- `messages.ts` — every Ukrainian string, so wording can be changed without touching
  logic (SPEC §9 asks for exactly this separation).
- `bot.ts` — grammY handlers: `/start`, `/today`, `/menu`, `/shopping`, `/rate`, plus
  the approval callbacks.
- `scheduler.ts` — `runTick`, and the in-process cron registration.

A leftovers slot gets different copy: reheat, nothing to cook. SPEC §9 calls this out
specifically, and it is the difference between a useful reminder and a wrong one.

### 6. Web

A minimal `/settings`: notify times, calorie target, and the button that issues a
binding code. SPEC §7 lists the page; M5 needs the code-issuing part of it.

## Out of scope

Generator weight tuning on `/settings` (SPEC §7 lists it, but nothing in M5 depends on
it). Retailers and the ATB research note are M6.

## Tests

SPEC §12 excludes Telegram handlers — thin wrappers over a tested domain. So:

- `domain/reminders.ts` gets full unit coverage, including the exact-minute matching
  and unbound recipients.
- The webhook secret check and the cron bearer check get end-to-end tests, because
  those are auth boundaries.
- Approval transitions (`REQUIRED_APPROVALS`, draft → approved) are service-level and
  get integration tests against a real database.

**What cannot be verified here:** actually delivering a message needs a real bot
token. The flow is exercised up to the point of sending; the send itself is not.
That gap is stated in the pull request rather than implied away.

## Acceptance — what is verified, and what is not

**Verified.**

- [x] `domain/reminders.ts` — 24 unit tests: exact-minute matching, a minute early or
      late stays silent, disabled reminders, unplanned meals, two people with different
      times, and that the same wall clock behaves identically either side of the
      2026-03-29 Kyiv transition
- [x] Chat binding — 18 service tests: single-use, expiry refused, unknown and empty
      codes refused, case and whitespace tolerated, a chat moving between users, and
      the code cleared from the row on redemption
- [x] Approval transitions — both people required by default, `draft`→`approved` only
      on the last one, idempotent for a repeat press, `REQUIRED_APPROVALS=1` honoured,
      revocation returning to draft, **and approvals dropped when a week is
      regenerated** — without that cascade a fresh menu would arrive pre-approved
- [x] `POST /api/cron/tick` — 401 without a token, and with one it returns an honest
      report: `{"wallClock":"11:30","date":"2026-08-05","skipped":["bot_not_configured","no_bound_chats"]}`
- [x] `POST /api/telegram/webhook` — 503 when the bot token is unset, rather than
      accepting unauthenticated updates
- [x] `/settings` renders the reminder times, the calorie target and the code button
- [x] Migration `0001_telegram_link_codes.sql` applies cleanly (additive `ALTER TABLE`)
- [x] 264 unit tests, 27 E2E, typecheck and build clean; the four-item nav still fits
      375px

**Not verified: actually delivering a message.** That needs a real bot token and a
public HTTPS webhook, neither of which exists here. Everything up to `bot.api.sendMessage`
is exercised; the send itself is not. So the SPEC §13 criterion — "the full cycle runs
without opening a browser" — is **built and unit-tested but not observed end to end**.
Stated plainly rather than implied away.

To try it: set `TELEGRAM_BOT_TOKEN` and `TELEGRAM_WEBHOOK_SECRET`, register the webhook,
take a code from `/settings`, send `/start <code>`, then force the plan with
`SCHEDULE_WEEKLY_PLAN_AT` set to a minute from now.

## Risks

- **Double sends.** The tick matches an exact minute, so a restart within the same
  minute could repeat a reminder. Acceptable for a two-person app, and noted; the
  alternative is a delivery log, which is more state than the problem deserves.
- **Webhook authenticity.** Telegram must echo `TELEGRAM_WEBHOOK_SECRET` in
  `X-Telegram-Bot-Api-Secret-Token`. Without that check the endpoint accepts forged
  updates from anyone.
- **A bound chat is an identity.** Whoever holds a valid code becomes that user, so
  codes are single-use and short-lived.
