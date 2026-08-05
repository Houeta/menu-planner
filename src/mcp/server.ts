import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { WebStandardStreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js';

import { registerMenuPlannerTools } from './tools';

/**
 * MCP server factory (SPEC §8).
 *
 * Stateless on purpose: a fresh server and transport per request, no session ids.
 * Sessions would buy resumable streams, which a tool-only server for two people
 * does not need, and would add state to something that currently has none.
 *
 * `WebStandardStreamableHTTPServerTransport` takes a `Request` and returns a
 * `Response`, which is exactly the shape of a Next route handler. The Node-oriented
 * `StreamableHTTPServerTransport` would need an `IncomingMessage`/`ServerResponse`
 * adapter that the App Router does not provide.
 */

const SERVER_NAME = 'menu-planner';
const SERVER_VERSION = '0.1.0';

export function createMcpServer(): McpServer {
  const server = new McpServer({ name: SERVER_NAME, version: SERVER_VERSION });
  registerMenuPlannerTools(server);
  return server;
}

/**
 * Handles one MCP request end to end.
 *
 * `enableJsonResponse` makes the reply a complete JSON body rather than an SSE
 * stream, which is what allows the server to be torn down as soon as
 * `handleRequest` resolves — with a stream still open, closing here would truncate
 * the response.
 */
export async function handleMcpRequest(request: Request): Promise<Response> {
  const server = createMcpServer();
  const transport = new WebStandardStreamableHTTPServerTransport({
    enableJsonResponse: true,
  });

  try {
    await server.connect(transport);
    return await transport.handleRequest(request);
  } finally {
    await server.close().catch((error: unknown) => {
      console.error('Failed to close MCP server:', error);
    });
  }
}
