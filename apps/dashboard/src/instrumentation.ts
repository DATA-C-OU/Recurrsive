/**
 * What this server does once, as it starts (Next.js calls `register`).
 *
 * Every page it answers with, the framework's own "not found" and error
 * pages included, says that nothing on the way may change it
 * (`packages/pages/unaltered.ts`): a CDN that adds a script to the pages it
 * passes leaves such a page alone.
 */
export async function register(): Promise<void> {
  // Only where pages are answered by Node's http server, which is every way this app is run. Said this way round, the
  // build leaves the import out of what it makes for any other runtime
  if (process.env.NEXT_RUNTIME === 'nodejs') {
    const { ServerResponse } = await import('node:http');
    const { keepPagesUnaltered } = await import('../../../packages/pages/unaltered');
    keepPagesUnaltered(ServerResponse);
  }
}
