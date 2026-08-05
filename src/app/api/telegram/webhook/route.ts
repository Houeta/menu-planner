import { webhookCallback } from 'grammy';

import { getBot } from '@/bot/bot';
import { requireSecret } from '@/lib/env';

/**
 * Telegram webhook (SPEC §9).
 *
 * The secret token is not optional. Telegram echoes
 * `TELEGRAM_WEBHOOK_SECRET` in `X-Telegram-Bot-Api-Secret-Token`, and grammY
 * rejects anything else — without it this endpoint would accept forged updates from
 * anyone who guessed the URL, and an update is enough to bind a chat or approve a
 * menu.
 *
 * Register it once with:
 *   curl "https://api.telegram.org/bot<TOKEN>/setWebhook" \
 *     -d "url=<APP_BASE_URL>/api/telegram/webhook" \
 *     -d "secret_token=<TELEGRAM_WEBHOOK_SECRET>"
 */

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type Handler = (request: Request) => Promise<Response>;

let handler: Promise<Handler> | null = null;

function getHandler(): Promise<Handler> {
  handler ??= (async () => {
    const secretToken = requireSecret('TELEGRAM_WEBHOOK_SECRET', 'Telegram-вебхук');
    const bot = await getBot();
    return webhookCallback(bot, 'std/http', { secretToken });
  })();
  return handler;
}

export async function POST(request: Request): Promise<Response> {
  try {
    return await (await getHandler())(request);
  } catch (error) {
    // A missing token must fail loudly rather than silently accept updates.
    console.error('Telegram webhook is not configured or failed:', error);
    return new Response(
      JSON.stringify({ error: 'telegram_not_configured' }),
      { status: 503, headers: { 'content-type': 'application/json' } },
    );
  }
}
