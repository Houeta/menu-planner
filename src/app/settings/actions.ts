'use server';

import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';

import { isWallClockTime } from '@/domain/dates';
import { InvalidInputError, isServiceError } from '@/services/errors';
import { issueLinkCode, unbindChat, updateUserPreferences } from '@/services/users';

/**
 * Settings actions (SPEC §7, §9).
 *
 * Plain `<form>` handlers so the page works without JavaScript, and outcomes are
 * reported by redirecting with a query parameter — including the binding code, which
 * has to survive the navigation to be readable.
 */

const SETTINGS_PATH = '/settings';

function parseUserId(value: FormDataEntryValue | null): number {
  const id = Number(value);
  if (!Number.isInteger(id) || id <= 0) {
    throw new InvalidInputError('Некоректний користувач');
  }
  return id;
}

/** Empty means "disabled", which is a legitimate value, not a validation failure. */
function parseNotifyTime(value: FormDataEntryValue | null, field: string): string | null {
  const raw = String(value ?? '').trim();
  if (raw.length === 0) return null;

  if (!isWallClockTime(raw)) {
    throw new InvalidInputError(`«${raw}» не схоже на час у форматі ГГ:ХХ (${field})`);
  }
  return raw;
}

function parseKcal(value: FormDataEntryValue | null): number | null {
  const raw = String(value ?? '').trim();
  if (raw.length === 0) return null;

  const parsed = Number(raw);
  if (!Number.isFinite(parsed) || parsed <= 0) {
    throw new InvalidInputError(`«${raw}» не схоже на кількість калорій`);
  }
  return parsed;
}

/**
 * Reads one person's own daily band.
 *
 * An inverted band is rejected rather than quietly swapped: it means the person
 * mistyped, and reinterpreting their numbers would plan a week against a target
 * they never chose. Filling in only one side is fine — that reads as "about this
 * much", and the domain closes the band (see `domain/kcal-targets.ts`).
 */
function parseKcalBand(formData: FormData): {
  readonly dailyKcalMin: number | null;
  readonly dailyKcalMax: number | null;
} {
  const min = parseKcal(formData.get('dailyKcalMin'));
  const max = parseKcal(formData.get('dailyKcalMax'));

  if (min !== null && max !== null && min > max) {
    throw new InvalidInputError(
      `Мінімум (${min}) не може бути більшим за максимум (${max})`,
    );
  }

  return { dailyKcalMin: min, dailyKcalMax: max };
}

async function reportOutcome(
  operation: () => Promise<Record<string, string>>,
): Promise<never> {
  let outcome: Record<string, string>;

  try {
    outcome = await operation();
  } catch (error) {
    if (!isServiceError(error)) throw error;
    outcome = { error: error.message };
  }

  redirect(`${SETTINGS_PATH}?${new URLSearchParams(outcome).toString()}`);
}

export async function updatePreferencesFormAction(formData: FormData): Promise<void> {
  const userId = parseUserId(formData.get('userId'));

  await reportOutcome(async () => {
    await updateUserPreferences(userId, {
      notifyBreakfast: parseNotifyTime(formData.get('notifyBreakfast'), 'сніданок'),
      notifyLunch: parseNotifyTime(formData.get('notifyLunch'), 'обід'),
      notifyDinner: parseNotifyTime(formData.get('notifyDinner'), 'вечеря'),
      ...parseKcalBand(formData),
    });

    revalidatePath(SETTINGS_PATH);
    return { saved: '1' };
  });
}

/**
 * Issues a binding code and shows it once.
 *
 * The code goes in the query string because that is the only place it can be read
 * after the redirect. It is short-lived and single-use, so exposing it in a URL the
 * person just navigated to is an acceptable trade for a page that works without
 * JavaScript.
 */
export async function issueLinkCodeFormAction(formData: FormData): Promise<void> {
  const userId = parseUserId(formData.get('userId'));

  await reportOutcome(async () => {
    const { code } = await issueLinkCode(userId);
    revalidatePath(SETTINGS_PATH);
    return { code };
  });
}

export async function unbindChatFormAction(formData: FormData): Promise<void> {
  const userId = parseUserId(formData.get('userId'));

  await reportOutcome(async () => {
    await unbindChat(userId);
    revalidatePath(SETTINGS_PATH);
    return { unbound: '1' };
  });
}
