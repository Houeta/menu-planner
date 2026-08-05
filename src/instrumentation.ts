/**
 * Server startup hook.
 *
 * Next calls `register()` once when the server boots, which is the right place to
 * start the in-process scheduler (SPEC §9, `CRON_MODE=in-process`).
 *
 * Note what is deliberately NOT done here: applying migrations. SPEC §1 forbids the
 * app migrating its own schema, so that stays an explicit step — the `migrate` service
 * in docker-compose.yml, or `npm run db:migrate`.
 */
export async function register(): Promise<void> {
  // Only the Node.js runtime can run cron or reach SQLite.
  if (process.env.NEXT_RUNTIME !== 'nodejs') return;

  const { startInProcessScheduler } = await import('@/bot/scheduler');

  try {
    startInProcessScheduler();
  } catch (error) {
    // A misconfigured scheduler must not stop the web UI from serving.
    console.error('Failed to start the in-process scheduler:', error);
  }
}
