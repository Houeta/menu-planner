import { isServiceError, type ServiceErrorPayload } from '@/services/errors';

/**
 * Server Action return envelope.
 *
 * Server Actions must not throw domain errors: Next turns an uncaught throw into
 * an opaque "An error occurred in the Server Components render" in production,
 * which would discard exactly the information the caller needs — the ingredient
 * suggestions that let a person fix the form in one step.
 *
 * So every action returns a result, and the structured payload defined in
 * `services/errors.ts` travels to the client unchanged. This is the same payload
 * the MCP server returns, which is the point (SPEC §8).
 */
export type ActionResult<T> =
  | { readonly ok: true; readonly data: T }
  | { readonly ok: false; readonly error: ServiceErrorPayload };

const UNEXPECTED_ERROR: ServiceErrorPayload = {
  error: 'invalid_input',
  message: 'Щось пішло не так. Спробуйте ще раз.',
};

/**
 * Runs an action, converting service errors into a serialisable result.
 *
 * Unexpected errors are logged server-side with full detail and reported to the
 * client as a generic message — details of an internal failure are not the user's
 * problem and may leak internals.
 */
export async function runAction<T>(operation: () => Promise<T>): Promise<ActionResult<T>> {
  try {
    return { ok: true, data: await operation() };
  } catch (error) {
    if (isServiceError(error)) {
      return { ok: false, error: error.toPayload() };
    }
    console.error('Unexpected error in server action:', error);
    return { ok: false, error: UNEXPECTED_ERROR };
  }
}
