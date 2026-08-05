import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';

import {
  DISH_IMAGE_ROUTE,
  MAX_IMAGE_BYTES,
  dishImageFileName,
  imageKindOfFileName,
  parseDishImageName,
  validateImageBytes,
  type ImageKind,
  type ImageRejection,
} from '@/domain/images';
import { getEnv } from '@/lib/env';
import { InvalidInputError } from './errors';

/**
 * Storing and serving uploaded dish photos.
 *
 * The only part of this application that writes outside the database. It lives in
 * the service layer for the usual reason (SPEC §2: web, MCP and the bot all go
 * through here), and stays thin: every rule about what an image IS lives in
 * `domain/images.ts`, which needs no filesystem to be tested.
 *
 * Files are content-addressed. The uploader's filename is never used — not
 * sanitised, not stored, simply discarded — so there is nothing for it to influence.
 */

/** Digest length: 16 hex chars is ~64 bits, far more than a household needs. */
const DIGEST_LENGTH = 16;

/** Developer-facing reason → Ukrainian message for the person uploading. */
const REJECTION_MESSAGES: Readonly<Record<ImageRejection, string>> = {
  empty: 'Файл порожній',
  too_large: `Файл завеликий — максимум ${Math.round(MAX_IMAGE_BYTES / (1024 * 1024))} МБ`,
  unsupported_format: 'Підтримуються лише JPEG, PNG, WEBP і GIF',
};

function uploadsRoot(): string {
  return resolve(getEnv().UPLOADS_DIR);
}

/**
 * Absolute path of a stored image, or `null` when the name is not one we emitted.
 *
 * The name is validated by `parseDishImageName` before being joined onto the
 * resolved root, so a traversal attempt fails on the pattern rather than relying on
 * path arithmetic to catch it.
 */
function storedPath(name: string): string | null {
  if (parseDishImageName(`${DISH_IMAGE_ROUTE}/${name}`) === null) return null;
  return join(uploadsRoot(), name);
}

export type StoredDishImage = {
  /** Value to put in `dishes.imageUrl`. */
  readonly url: string;
  readonly kind: ImageKind;
};

/**
 * Validates an uploaded file and stores it, returning the path to serve it from.
 *
 * Re-uploading the same photo is a no-op returning the same path, because the name
 * is the content digest.
 */
export async function storeDishImage(file: File): Promise<StoredDishImage> {
  if (file.size > MAX_IMAGE_BYTES) {
    // Checked before reading, so an oversized upload is not pulled into memory.
    throw new InvalidInputError(REJECTION_MESSAGES.too_large);
  }

  const bytes = new Uint8Array(await file.arrayBuffer());
  const validation = validateImageBytes(bytes);
  if (!validation.ok) {
    throw new InvalidInputError(REJECTION_MESSAGES[validation.reason]);
  }

  const digest = createHash('sha256').update(bytes).digest('hex').slice(0, DIGEST_LENGTH);
  const name = dishImageFileName(digest, validation.kind);

  const root = uploadsRoot();
  await mkdir(root, { recursive: true });
  await writeFile(join(root, name), bytes);

  return { url: `${DISH_IMAGE_ROUTE}/${name}`, kind: validation.kind };
}

export type DishImageFile = {
  readonly bytes: Uint8Array;
  readonly kind: ImageKind;
};

/**
 * Reads a stored image back, or `null` when the name is unknown or the file absent.
 *
 * A missing file is not worth throwing over: the row referencing it may predate a
 * restore, and a broken picture is a better outcome than a 500 on a page that is
 * otherwise fine.
 */
export async function readDishImage(name: string): Promise<DishImageFile | null> {
  const path = storedPath(name);
  const kind = imageKindOfFileName(name);
  if (path === null || kind === null) return null;

  try {
    const buffer = await readFile(path);
    return { bytes: new Uint8Array(buffer), kind };
  } catch {
    return null;
  }
}
