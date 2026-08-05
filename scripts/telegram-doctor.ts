import { Bot } from 'grammy';

import { getEnv } from '../src/lib/env';

/**
 * Reports what Telegram actually thinks about this bot, and can register a webhook.
 *
 * Written because the previous failure mode was total silence: a `/start` reached
 * Telegram, Telegram had nowhere to deliver it, and nothing in the app ran. There was
 * no way to tell that apart from a wrong code, an expired code, or a crashed handler.
 * Every line below answers one of those questions.
 *
 *   npm run bot:doctor    — report only, changes nothing
 *   npm run bot:webhook   — register the webhook from APP_BASE_URL, then report
 *
 * Never prints the token.
 */

function mask(value: string | undefined): string {
  if (value === undefined || value.length === 0) return 'не задано';
  return `задано (${value.length} символів)`;
}

function isReachablePublicly(url: string): boolean {
  try {
    const { protocol, hostname } = new URL(url);
    if (protocol !== 'https:') return false;
    return !(
      hostname === 'localhost' ||
      hostname === '127.0.0.1' ||
      hostname === '0.0.0.0' ||
      hostname.startsWith('192.168.') ||
      hostname.startsWith('10.') ||
      hostname.endsWith('.local')
    );
  } catch {
    return false;
  }
}

async function main(): Promise<void> {
  const shouldRegister = process.argv.includes('--register');
  const env = getEnv();

  console.log('— Налаштування —');
  console.log(`  TELEGRAM_MODE            ${env.TELEGRAM_MODE}`);
  console.log(`  TELEGRAM_BOT_TOKEN       ${mask(env.TELEGRAM_BOT_TOKEN)}`);
  console.log(`  TELEGRAM_WEBHOOK_SECRET  ${mask(env.TELEGRAM_WEBHOOK_SECRET)}`);
  console.log(`  APP_BASE_URL             ${env.APP_BASE_URL}`);

  if (env.TELEGRAM_BOT_TOKEN === undefined || env.TELEGRAM_BOT_TOKEN.length === 0) {
    console.error('\n✗ Без TELEGRAM_BOT_TOKEN бот не запускається взагалі.');
    process.exitCode = 1;
    return;
  }

  const bot = new Bot(env.TELEGRAM_BOT_TOKEN);
  const me = await bot.api.getMe();
  console.log(`\n✓ Токен робочий: @${me.username} (id ${me.id})`);

  if (shouldRegister) {
    if (env.TELEGRAM_WEBHOOK_SECRET === undefined) {
      console.error(
        '\n✗ Для webhook потрібен TELEGRAM_WEBHOOK_SECRET — інакше роут віддає 503.',
      );
      process.exitCode = 1;
      return;
    }
    if (!isReachablePublicly(env.APP_BASE_URL)) {
      console.error(
        `\n✗ ${env.APP_BASE_URL} недосяжний з інтернету. Telegram вимагає публічний https.` +
          '\n  Для домашнього запуску використовуйте TELEGRAM_MODE=polling.',
      );
      process.exitCode = 1;
      return;
    }

    const url = `${env.APP_BASE_URL.replace(/\/$/, '')}/api/telegram/webhook`;
    await bot.api.setWebhook(url, {
      secret_token: env.TELEGRAM_WEBHOOK_SECRET,
      allowed_updates: ['message', 'callback_query'],
    });
    console.log(`✓ Webhook зареєстровано: ${url}`);
  }

  const info = await bot.api.getWebhookInfo();
  console.log('\n— Що бачить Telegram —');
  console.log(`  webhook URL              ${info.url === '' ? '(не зареєстровано)' : info.url}`);
  console.log(`  апдейтів у черзі         ${info.pending_update_count}`);
  if (info.last_error_message !== undefined) {
    console.log(`  остання помилка          ${info.last_error_message}`);
  }

  // The diagnosis the silence needed.
  console.log('\n— Висновок —');
  if (env.TELEGRAM_MODE === 'polling') {
    if (info.url === '') {
      console.log('  ✓ Режим polling і webhook не зареєстрований — /start має працювати,');
      console.log('    доки застосунок запущений. Перевірте лог: «Telegram: polling as @…».');
    } else {
      console.log('  ✗ Режим polling, але webhook зареєстрований — Telegram віддає апдейти');
      console.log('    йому, а getUpdates відмовляє. Перезапуск застосунку це виправить:');
      console.log('    при старті polling сам знімає webhook.');
    }
    return;
  }

  if (info.url === '') {
    console.log('  ✗ Режим webhook, але webhook не зареєстрований — апдейти нікуди не йдуть.');
    console.log('    Це і є причина тишини. Запустіть: npm run bot:webhook');
  } else if (env.TELEGRAM_WEBHOOK_SECRET === undefined) {
    console.log('  ✗ Webhook зареєстрований, але TELEGRAM_WEBHOOK_SECRET не заданий —');
    console.log('    роут відповідає 503 на кожен апдейт.');
  } else {
    console.log('  ✓ Режим webhook налаштований повністю.');
  }
}

main().catch((error: unknown) => {
  console.error('Помилка перевірки:', error);
  process.exitCode = 1;
});
