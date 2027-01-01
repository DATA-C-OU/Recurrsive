#!/usr/bin/env node

/**
 * @module server/bin
 *
 * CLI entry point for the API server.
 *
 * Starts the Fastify server on the configured port (default: 3000).
 * The port can be overridden via the `PORT` environment variable.
 * `password-link <username or email>` prints a link to a new password
 * instead, and starts nothing. So does `let-in`, where the server is one
 * person's on their own computer: what signs their browser in, a line each
 * (`let-in 2` prints two).
 *
 * @packageDocumentation
 */

import { PRODUCT } from '#core';

const PORT = parseInt(process.env['PORT'] ?? '3000', 10);
const HOST = process.env['HOST'] ?? '0.0.0.0';

/** Print the link, and nothing of a log around it. */
async function printPasswordLink(who: string | undefined): Promise<void> {
  process.env['LOG_LEVEL'] = 'error';
  const { passwordLink } = await import('./password-link.js');
  const { made, says } = await passwordLink(who);
  (made ? process.stdout : process.stderr).write(`${says}\n`);
  process.exitCode = made ? 0 : 1;
}

/** Print what lets the person of this computer in, a line for each who enters, and nothing of a log around it. */
async function printWayIn(howMany: string | undefined): Promise<void> {
  process.env['LOG_LEVEL'] = 'error';
  const { letIn } = await import('./let-in.js');
  const { tokens, refused } = await letIn(Number(howMany ?? 1));
  if (refused) process.stderr.write(`${refused}\n`);
  for (const token of tokens) process.stdout.write(`${token}\n`);
  process.exitCode = refused ? 1 : 0;
}

/** What is run instead of the server, by the word it is asked with. */
const INSTEAD: Readonly<Record<string, (argument: string | undefined) => Promise<void>>> = { 'password-link': printPasswordLink, 'let-in': printWayIn };

async function serve(): Promise<void> {
  const { createServer } = await import('./index.js');
  const { closeLog, openLog } = await import('./log.js');
  const { recoverAsLeasesLapse } = await import('./boot-recovery.js');
  const log = openLog();
  const app = await createServer({
    port: PORT,
    host: HOST,
    logger: log,
  });

  // Close what a stopped server left open (runs, clones), and ask again for what waited in it: now for a process that has stopped, and for one
  // still running as a rollout replaces it, once its lease lapses
  const stopRecovery = recoverAsLeasesLapse((err) => app.log.warn(`Could not close the work a restart interrupted: ${err instanceof Error ? err.message : String(err)}`));
  app.addHook('preClose', async () => { stopRecovery(); });

  /** The process ends once its log has: what was logged last is written where it can be, and holds nothing where it cannot (./log.ts). */
  const exit = async (code: number): Promise<never> => {
    await closeLog(log);
    process.exit(code);
  };

  // A server told to stop closes what it has open, ends its log, and exits; a second signal starts nothing again
  let stopping = false;
  const shutdown = async (signal: string): Promise<void> => {
    if (stopping) return;
    stopping = true;
    let code = 0;
    app.log.info(`Received ${signal}, shutting down gracefully…`);
    try {
      await app.close();
      app.log.info('Server closed');
    } catch (err) {
      code = 1;
      app.log.error(`Error during shutdown: ${err instanceof Error ? err.message : String(err)}`);
    }
    await exit(code);
  };

  process.on('SIGTERM', () => void shutdown('SIGTERM'));
  process.on('SIGINT', () => void shutdown('SIGINT'));

  try {
    await app.listen({ port: PORT, host: HOST });

    app.log.info(`
┌──────────────────────────────────────────────────────┐
│                                                      │
│   🔄 ${PRODUCT.name} API Server                           │
│                                                      │
│   REST API:    http://${HOST}:${PORT}                 │
│   WebSocket:   ws://${HOST}:${PORT}/ws                │
│   Health:      http://${HOST}:${PORT}/health          │
│                                                      │
│   Every route, generated from what is registered:    │
│     GET /api/v1/openapi.json                         │
│                                                      │
└──────────────────────────────────────────────────────┘
`);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    app.log.error(`Failed to start server: ${message}`);
    await exit(1);
  }
}

const [asked = '', argument] = process.argv.slice(2);
(Object.hasOwn(INSTEAD, asked) ? INSTEAD[asked]!(argument) : serve()).catch((err: unknown) => {
  const message = err instanceof Error ? err.message : String(err);
  process.stderr.write(`[${PRODUCT.id}-server] Fatal error: ${message}\n`);
  process.exit(1);
});
