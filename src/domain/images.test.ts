import { describe, expect, it } from 'vitest';

import {
  MAX_IMAGE_BYTES,
  detectImageKind,
  dishImageFileName,
  isAllowedImageSource,
  parseDishImageName,
  validateImageBytes,
} from './images';

/**
 * Image handling is a boundary, so it is tested like one.
 *
 * The rule that matters: the file's own bytes decide what it is. A `.jpg`
 * extension and an `image/jpeg` content type are both caller-supplied strings, and
 * trusting either is how an upload form starts serving HTML.
 */

/** Minimal byte prefixes — enough for signature detection, not real images. */
const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]);
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const GIF = new Uint8Array([0x47, 0x49, 0x46, 0x38, 0x39, 0x61]);
const WEBP = new Uint8Array([
  0x52, 0x49, 0x46, 0x46, 0x24, 0x00, 0x00, 0x00, 0x57, 0x45, 0x42, 0x50,
]);
const HTML = new Uint8Array([0x3c, 0x21, 0x44, 0x4f, 0x43, 0x54, 0x59, 0x50, 0x45]);
const SVG = new Uint8Array([0x3c, 0x73, 0x76, 0x67, 0x20]);

describe('detectImageKind', () => {
  it('recognises the formats a phone camera or a browser produces', () => {
    expect(detectImageKind(JPEG)).toBe('jpeg');
    expect(detectImageKind(PNG)).toBe('png');
    expect(detectImageKind(GIF)).toBe('gif');
    expect(detectImageKind(WEBP)).toBe('webp');
  });

  it('rejects anything else, whatever it claims to be', () => {
    expect(detectImageKind(HTML)).toBeNull();
    expect(detectImageKind(new Uint8Array([]))).toBeNull();
    expect(detectImageKind(new Uint8Array([0xff, 0xd8]))).toBeNull(); // truncated JPEG
  });

  it('rejects SVG', () => {
    // SVG is a script container. Served from our own origin it would be an XSS
    // vector, and no phone produces one — so it is simply not an accepted format.
    expect(detectImageKind(SVG)).toBeNull();
  });

  it('does not accept a RIFF container that is not WEBP', () => {
    const riffWave = new Uint8Array([
      0x52, 0x49, 0x46, 0x46, 0x24, 0x00, 0x00, 0x00, 0x57, 0x41, 0x56, 0x45,
    ]);
    expect(detectImageKind(riffWave)).toBeNull();
  });
});

describe('validateImageBytes', () => {
  it('accepts a real image within the size limit', () => {
    const result = validateImageBytes(JPEG);
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.kind).toBe('jpeg');
  });

  it('rejects an empty file', () => {
    const result = validateImageBytes(new Uint8Array([]));
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.reason).toBe('empty');
  });

  it('rejects a file that is too large', () => {
    const tooBig = new Uint8Array(MAX_IMAGE_BYTES + 1);
    tooBig.set(JPEG, 0);

    const result = validateImageBytes(tooBig);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.reason).toBe('too_large');
  });

  it('accepts a file exactly at the limit', () => {
    const atLimit = new Uint8Array(MAX_IMAGE_BYTES);
    atLimit.set(PNG, 0);

    expect(validateImageBytes(atLimit).ok).toBe(true);
  });

  it('rejects a non-image by its bytes', () => {
    const result = validateImageBytes(HTML);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.reason).toBe('unsupported_format');
  });
});

describe('dishImageFileName', () => {
  it('builds a name from the digest and the detected kind', () => {
    expect(dishImageFileName('d41d8cd98f00b204', 'jpeg')).toBe('d41d8cd98f00b204.jpg');
    expect(dishImageFileName('d41d8cd98f00b204', 'png')).toBe('d41d8cd98f00b204.png');
    expect(dishImageFileName('d41d8cd98f00b204', 'webp')).toBe('d41d8cd98f00b204.webp');
    expect(dishImageFileName('d41d8cd98f00b204', 'gif')).toBe('d41d8cd98f00b204.gif');
  });
});

describe('parseDishImageName', () => {
  it('reads back a name this module produced', () => {
    expect(parseDishImageName('/api/dish-images/d41d8cd98f00b204.jpg')).toBe('d41d8cd98f00b204.jpg');
  });

  it('refuses a path that tries to escape the directory', () => {
    // The route handler uses this as its whitelist, so traversal has to die here.
    expect(parseDishImageName('/api/dish-images/../../etc/passwd')).toBeNull();
    expect(parseDishImageName('/api/dish-images/..%2Fsecret.jpg')).toBeNull();
    expect(parseDishImageName('/api/dish-images/sub/dir.jpg')).toBeNull();
  });

  it('refuses anything that is not a hex digest with a known extension', () => {
    expect(parseDishImageName('/api/dish-images/d41d8cd98f00b204.svg')).toBeNull();
    expect(parseDishImageName('/api/dish-images/d41d8cd98f00b204')).toBeNull();
    expect(parseDishImageName('/api/dish-images/ЖЖЖ.jpg')).toBeNull();
    expect(parseDishImageName('/other/d41d8cd98f00b204.jpg')).toBeNull();
    expect(parseDishImageName('d41d8cd98f00b204.jpg')).toBeNull();
  });
});

describe('isAllowedImageSource', () => {
  it('accepts an https link someone pasted', () => {
    expect(isAllowedImageSource('https://example.com/borscht.jpg')).toBe(true);
  });

  it('accepts a path this app serves', () => {
    expect(isAllowedImageSource('/api/dish-images/d41d8cd98f00b204.jpg')).toBe(true);
  });

  it('rejects schemes that are not links to a picture', () => {
    // `javascript:` in an <img src> is inert in modern browsers, but this value is
    // also rendered into Telegram and MCP output, so it never gets stored.
    expect(isAllowedImageSource('javascript:alert(1)')).toBe(false);
    expect(isAllowedImageSource('data:image/svg+xml;base64,PHN2Zy8+')).toBe(false);
    expect(isAllowedImageSource('file:///etc/passwd')).toBe(false);
  });

  it('rejects plain http, because a mixed-content image silently fails anyway', () => {
    expect(isAllowedImageSource('http://example.com/borscht.jpg')).toBe(false);
  });

  it('rejects an arbitrary internal path', () => {
    expect(isAllowedImageSource('/etc/passwd')).toBe(false);
    expect(isAllowedImageSource('')).toBe(false);
  });
});
