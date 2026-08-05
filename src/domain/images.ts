/**
 * Dish pictures: what counts as one, and what it may be called.
 *
 * A dish image arrives one of two ways — a pasted link, or a photo off a phone —
 * and both are untrusted input. The rules here are deliberately pure so they can be
 * tested without a filesystem, and applied identically by the upload service, the
 * route handler that serves the file back, and the schema that validates the field.
 *
 * The load-bearing decision: **the bytes decide the format**. A filename extension
 * and a `Content-Type` header are both supplied by whoever is uploading, so an
 * upload directory that trusts them is one `.jpg` away from serving HTML from our
 * own origin.
 */

/** 8 MB — comfortably more than a phone photo, far less than a video. */
export const MAX_IMAGE_BYTES = 8 * 1024 * 1024;

/** Path prefix the app serves uploaded pictures from. */
export const DISH_IMAGE_ROUTE = '/api/dish-images';

/** Raster formats a camera or browser actually produces. */
export type ImageKind = 'jpeg' | 'png' | 'webp' | 'gif';

const EXTENSION: Readonly<Record<ImageKind, string>> = {
  jpeg: 'jpg',
  png: 'png',
  webp: 'webp',
  gif: 'gif',
};

export const IMAGE_MIME: Readonly<Record<ImageKind, string>> = {
  jpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
  gif: 'image/gif',
};

/** Reverse of `EXTENSION`, for serving a stored file with the right type. */
const KIND_BY_EXTENSION: Readonly<Record<string, ImageKind>> = {
  jpg: 'jpeg',
  png: 'png',
  webp: 'webp',
  gif: 'gif',
};

function startsWith(bytes: Uint8Array, signature: readonly number[]): boolean {
  if (bytes.length < signature.length) return false;
  return signature.every((byte, index) => bytes[index] === byte);
}

/**
 * Identifies an image by its magic bytes, or `null` if it is not one we accept.
 *
 * SVG is absent on purpose: it is a script container, and serving one from this
 * origin would be a stored-XSS vector rather than a picture of dinner.
 */
export function detectImageKind(bytes: Uint8Array): ImageKind | null {
  // JPEG: SOI marker followed by the start of a segment.
  if (startsWith(bytes, [0xff, 0xd8, 0xff]) && bytes.length > 3) return 'jpeg';
  if (startsWith(bytes, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return 'png';
  if (startsWith(bytes, [0x47, 0x49, 0x46, 0x38])) return 'gif';

  // WEBP is a RIFF container, so the 'WEBP' form tag must be checked too — a WAV
  // file shares the first four bytes.
  if (
    startsWith(bytes, [0x52, 0x49, 0x46, 0x46]) &&
    bytes.length >= 12 &&
    startsWith(bytes.subarray(8, 12), [0x57, 0x45, 0x42, 0x50])
  ) {
    return 'webp';
  }

  return null;
}

export type ImageRejection = 'empty' | 'too_large' | 'unsupported_format';

export type ImageValidation =
  | { readonly ok: true; readonly kind: ImageKind }
  | { readonly ok: false; readonly reason: ImageRejection };

/** Everything that can be known about an upload from its bytes alone. */
export function validateImageBytes(bytes: Uint8Array): ImageValidation {
  if (bytes.length === 0) return { ok: false, reason: 'empty' };
  if (bytes.length > MAX_IMAGE_BYTES) return { ok: false, reason: 'too_large' };

  const kind = detectImageKind(bytes);
  if (kind === null) return { ok: false, reason: 'unsupported_format' };

  return { ok: true, kind };
}

/**
 * Storage name for an upload: its content digest plus the detected extension.
 *
 * Content-addressed for two reasons — the same photo added twice costs one file,
 * and the name carries nothing the uploader chose, so there is no filename left to
 * sanitise.
 */
export function dishImageFileName(digest: string, kind: ImageKind): string {
  return `${digest}.${EXTENSION[kind]}`;
}

/** The exact shape of a name this module emits. */
const STORED_NAME = /^([0-9a-f]{8,64})\.(jpg|png|webp|gif)$/;

/**
 * Extracts the stored file name from a value held in `dishes.image_url`.
 *
 * Returns `null` for anything that is not a name this module produced. This is the
 * route handler's whitelist, so it is written as "match the exact shape we emit"
 * rather than "reject the bad patterns we thought of" — traversal, encoded
 * separators and nested paths all fail by simply not matching.
 */
export function parseDishImageName(value: string): string | null {
  const prefix = `${DISH_IMAGE_ROUTE}/`;
  if (!value.startsWith(prefix)) return null;

  const name = value.slice(prefix.length);
  return STORED_NAME.test(name) ? name : null;
}

/** The format a stored name should be served as. */
export function imageKindOfFileName(name: string): ImageKind | null {
  const extension = STORED_NAME.exec(name)?.[2];
  return extension === undefined ? null : (KIND_BY_EXTENSION[extension] ?? null);
}

/**
 * Whether a value may be stored in `dishes.image_url`.
 *
 * Either an app-served upload, or an `https` link. Plain `http` is refused because
 * a browser on an HTTPS page blocks it anyway — accepting it would store a value
 * that silently never renders. `data:` and `javascript:` are refused because this
 * field is also rendered into Telegram messages and MCP responses, where an
 * `<img>`-only defence would not apply.
 */
export function isAllowedImageSource(value: string): boolean {
  if (value.length === 0) return false;
  if (parseDishImageName(value) !== null) return true;

  try {
    return new URL(value).protocol === 'https:';
  } catch {
    return false;
  }
}
