import { IMAGE_MIME } from '@/domain/images';
import { readDishImage } from '@/services/dish-images';

/**
 * Serves an uploaded dish photo.
 *
 * A route handler rather than a Server Action because this is a GET resource an
 * `<img>` element fetches, not a mutation — the one case beyond webhooks, MCP and
 * cron where SPEC §"стиль коду" leaves no alternative.
 *
 * `readDishImage` validates the name against the exact shape the uploader emits, so
 * a request for `../../etc/passwd` is a 404 here and never reaches the filesystem.
 */

/** Content-addressed names never change content, so this can cache hard. */
const IMMUTABLE = 'public, max-age=31536000, immutable';

export async function GET(
  _request: Request,
  { params }: { readonly params: Promise<{ readonly name: string }> },
): Promise<Response> {
  const { name } = await params;
  const image = await readDishImage(name);

  if (image === null) {
    return new Response('Not found', { status: 404 });
  }

  return new Response(image.bytes as unknown as BodyInit, {
    headers: {
      'Content-Type': IMAGE_MIME[image.kind],
      'Content-Length': String(image.bytes.byteLength),
      'Cache-Control': IMMUTABLE,
      // The bytes were format-checked on upload; a browser sniffing its way to a
      // different interpretation would undo that check.
      'X-Content-Type-Options': 'nosniff',
    },
  });
}
