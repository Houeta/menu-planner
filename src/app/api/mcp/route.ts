import { timingSafeEqual } from 'node:crypto';

import { requireSecret } from '@/lib/env';
import { handleMcpRequest } from '@/mcp/server';

/**
 * MCP endpoint (SPEC §8). A route handler rather than a Server Action because MCP
 * speaks JSON-RPC over HTTP — SPEC §1 reserves route handlers for exactly this,
 * plus webhooks and cron.
 *
 * Auth is a bearer token, not a session (SPEC §10). The token is compared in
 * constant time and never echoed back in any response.
 */

// libSQL needs Node, and this endpoint must never be prerendered or cached.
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

  // timingSafeEqual throws on a length mismatch, so that is checked first. Length
  // is not secret; the token content is.
  if (provided.length !== secret.length) return false;
  return timingSafeEqual(provided, secret);
}

/** Returns a response when the request must be rejected, otherwise `null`. */
function reject(request: Request): Response | null {
  let expected: string;
  try {
    expected = requireSecret('MCP_BEARER_TOKEN', 'MCP-сервер');
  } catch (error) {
    // Refuse loudly rather than serving the catalogue unauthenticated.
    console.error('MCP endpoint is not configured:', error);
    return jsonResponse(
      {
        error: 'mcp_not_configured',
        message: 'MCP_BEARER_TOKEN не налаштований. Див. .env.example.',
      },
      503,
    );
  }

  if (!isAuthorized(request, expected)) {
    return jsonResponse({ error: 'unauthorized' }, 401);
  }

  return null;
}

async function handle(request: Request): Promise<Response> {
  return reject(request) ?? handleMcpRequest(request);
}

export async function POST(request: Request): Promise<Response> {
  return handle(request);
}

/** Streamable HTTP uses GET to open a notification stream and DELETE to end a session. */
export async function GET(request: Request): Promise<Response> {
  return handle(request);
}

export async function DELETE(request: Request): Promise<Response> {
  return handle(request);
}
