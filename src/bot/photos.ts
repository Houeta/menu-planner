import { InputFile, type Api, type InlineKeyboard } from 'grammy';

import { parseDishImageName } from '@/domain/images';
import { readDishImage } from '@/services/dish-images';

/**
 * Getting a dish photo into a Telegram message.
 *
 * The decision this module exists to hold: **Telegram fetches a photo URL from its
 * own servers, so we may never hand it a URL that points back at us.** This app is a
 * household deployment with no public address (see `bot/polling.ts`), and uploaded
 * pictures are served from `/api/dish-images/...`, which sits behind the auth gate.
 * Building `APP_BASE_URL + imageUrl` would therefore fail — sometimes with a timeout,
 * sometimes with a login page delivered as a broken image.
 *
 * So an uploaded photo is read off disk and uploaded as bytes, and only a genuine
 * `https` link is passed through as a string. Everything else degrades to plain text:
 * a reminder that arrives without its picture is a minor disappointment, a reminder
 * that never arrives is a missed meal.
 */

/** Telegram rejects a photo caption longer than this. */
const CAPTION_LIMIT = 1024;

/** Either a URL Telegram can fetch itself, or bytes we upload. */
type SendablePhoto = string | InputFile;

/**
 * Turns `dishes.imageUrl` into something `sendPhoto` accepts, or `null`.
 *
 * `null` covers three cases the caller handles identically: no picture recorded, a
 * picture we cannot serve to Telegram, and a stored file that is no longer on disk —
 * a restore from a database-only backup leaves exactly that.
 */
export async function resolveDishPhoto(
  imageUrl: string | null,
): Promise<SendablePhoto | null> {
  if (imageUrl === null || imageUrl.length === 0) return null;

  const storedName = parseDishImageName(imageUrl);
  if (storedName === null) {
    // Not one of ours: only an https link is fetchable by Telegram.
    return imageUrl.startsWith('https://') ? imageUrl : null;
  }

  const file = await readDishImage(storedName);
  return file === null ? null : new InputFile(file.bytes, storedName);
}

export type DishMessageOptions = {
  readonly imageUrl: string | null;
  readonly replyMarkup?: InlineKeyboard;
};

/**
 * Sends the photo, reporting whether the text travelled with it as the caption.
 *
 * Failures are logged and swallowed on purpose. Telegram refuses an https link it
 * cannot fetch (404, hotlink protection, an expired CDN signature) with a 400, and
 * that has to degrade to a text message rather than lose the reminder.
 */
async function sendPhoto(
  api: Api,
  chatId: string | number,
  photo: SendablePhoto,
  caption: string | null,
  replyMarkup: InlineKeyboard | undefined,
): Promise<boolean> {
  try {
    await api.sendPhoto(chatId, photo, {
      ...(caption === null ? {} : { caption, parse_mode: 'HTML' as const }),
      // Buttons belong on whichever message ends up carrying the text.
      ...(caption !== null && replyMarkup !== undefined ? { reply_markup: replyMarkup } : {}),
    });
    return caption !== null;
  } catch (error) {
    console.error('Telegram: dish photo could not be sent, falling back to text:', error);
    return false;
  }
}

/**
 * Sends a dish message as a real photo when there is one, as text when there is not.
 *
 * `sendPhoto` rather than `sendDocument`, so Telegram renders an image inline instead
 * of an attachment nobody opens. When the text is too long to be a caption the photo
 * goes first and the text follows as its own message — truncating to fit a caption
 * would drop the ingredient list, which is the part being read in the kitchen.
 */
export async function sendDishMessage(
  api: Api,
  chatId: string | number,
  text: string,
  options: DishMessageOptions,
): Promise<void> {
  const photo = await resolveDishPhoto(options.imageUrl);
  const caption = text.length <= CAPTION_LIMIT ? text : null;

  if (photo !== null && (await sendPhoto(api, chatId, photo, caption, options.replyMarkup))) {
    return;
  }

  await api.sendMessage(chatId, text, {
    parse_mode: 'HTML',
    link_preview_options: { is_disabled: true },
    ...(options.replyMarkup === undefined ? {} : { reply_markup: options.replyMarkup }),
  });
}
