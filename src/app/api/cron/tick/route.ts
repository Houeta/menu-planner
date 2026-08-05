import { timingSafeEqual } from 'node:crypto';

import { runTick } from '@/bot/scheduler';
import { requireSecret } from '@/lib/env';

/**
 * External scheduling trigger (SPEC §9).
 *
 * Call this every minute from a Kubernetes CronJob or similar when
 * `CRON_MODE=external`. SPEC §9 notes the external variant survives restarts better
 * than an in-process timer — a process that is down misses its own timers silently,
 * whereas a failing CronJob is visible.
 *
 * It runs exactly the same `runTick` as the in-process scheduler, so the two cannot
 * drift apart.
 */

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const BEARER_PREFIX = 'Bearer ';

function jsonResponse(payload: unknown, status: number): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

function isAuthorized(request: Request, expected: string): boolean {
  const header = request.headers.get('authorization');
  if (header === null || !header.startsWith(BEARER_PREFIX)) return false;

  const provided = Buffer.from(header.slice(BEARER_PREFIX.length));
  const secret = Buffer.from(expected);

  if (provided.length !== secret.length) return false;
  return timingSafeEqual(provided, secret);
}

export async function POST(request: Request): Promise<Response> {
  let expected: string;
  try {
    expected = requireSecret('CRON_BEARER_TOKEN', 'зовнішній планувальник');
  } catch (error) {
    console.error('Cron endpoint is not configured:', error);
    return jsonResponse({ error: 'cron_not_configured' }, 503);
  }

  if (!isAuthorized(request, expected)) {
    return jsonResponse({ error: 'unauthorized' }, 401);
  }

  try {
    // The report is returned so a CronJob's logs show what actually happened.
    return jsonResponse(await runTick(), 200);
  } catch (error) {
    console.error('Cron tick failed:', error);
    return jsonResponse({ error: 'tick_failed' }, 500);
  }
}
