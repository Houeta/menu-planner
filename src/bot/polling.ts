import { getBot, isBotConfigured } from './bot';

/**
 * Long polling — the bot asks Telegram for updates instead of being told.
 *
 * This exists because the webhook could never work here. A webhook requires Telegram
 * to reach the app over public HTTPS, and this app's deployment target (SPEC §1: a
 * single service on a home machine) has no public address. The failure was silent: a
 * `/start` typed into the chat reached Telegram, Telegram had nowhere to deliver it,
 * and nothing in the app ever ran — no error, no log line, no reply.
 *
 * Polling inverts that. The process opens a long-lived request to Telegram and reads
 * updates back, needing no inbound connectivity, no certificate and no shared secret.
 * It is the correct default for a household deployment; `TELEGRAM_MODE=webhook`
 * remains for anyone who puts the app behind a public reverse proxy.
 *
 * Started from `instrumentation.ts` alongside the in-process scheduler, which already
 * establishes that this app runs background work inside the web process.
 */

let running: Promise<void> | null = null;

/**
 * Starts polling, unless the bot is unconfigured or already running.
 *
 * Deliberately does NOT throw when there is no token: an app without Telegram
 * configured must still serve the web UI, which is the whole point of the feature
 * being optional.
 */
export async function startLongPolling(): Promise<void> {
  if (running !== null) return;
  if (!isBotConfigured()) {
    console.info('Telegram: no TELEGRAM_BOT_TOKEN, bot not started.');
    return;
  }

  const bot = await getBot();

  // A webhook and polling are mutually exclusive on Telegram's side: while one is
  // registered, `getUpdates` is refused outright. Clearing it makes switching modes
  // work without a manual curl, and dropping pending updates avoids replaying a
  // backlog of stale commands against a freshly started process.
  await bot.api.deleteWebhook({ drop_pending_updates: true });

  const me = await bot.api.getMe();
  console.info(`Telegram: polling as @${me.username}.`);

  // `bot.start()` resolves only when the bot stops, so it is deliberately not
  // awaited — awaiting it would block server startup forever.
  running = bot
    .start({ allowed_updates: ['message', 'callback_query'] })
    .catch((error: unknown) => {
      running = null;
      // Polling failing must not take the web UI down with it.
      console.error('Telegram polling stopped with an error:', error);
    });
}

/** Stops polling. Safe to call when it was never started. */
export async function stopLongPolling(): Promise<void> {
  if (running === null) return;

  const bot = await getBot();
  await bot.stop();
  running = null;
}
