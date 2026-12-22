/**
 * @module @recurrsive/server/log
 *
 * The server's log, and its end. Lines are written to standard output
 * without holding a request for them; so that the last ones are not lost,
 * the logger writes what is left when the process exits, and there it
 * retries a write it cannot make for ever: a server whose log is piped to a
 * reader that has gone (`recurrsive-server | pino-pretty`, and one Ctrl-C
 * for both) closed everything and then never exited. The server ends its log
 * itself, through the event loop and within a bound, before it exits: what
 * can be written is, and what cannot does not hold the process.
 */

import pino from 'pino';

/** Where the server's log is written. */
export type ServerLog = ReturnType<typeof pino.destination>;

/** How long the end of the log may take: a reader that is alive and not reading is not waited for longer. */
const LOG_END_MS = 2_000;

/** The log on standard output, written as the logger writes by default: without waiting for each line. */
export function openLog(): ServerLog {
  return pino.destination({ fd: 1, sync: false });
}

/**
 * End the log: resolves when its last lines are written, when they cannot be
 * (its reader has gone), or after `withinMs`. From then on the log holds
 * nothing: the process can exit.
 */
export function closeLog(log: ServerLog, withinMs = LOG_END_MS): Promise<void> {
  return new Promise((resolve) => {
    let over = false;
    const done = (): void => {
      if (over) return;
      over = true;
      clearTimeout(waited);
      // What was not written by now is given up, so that nothing is left for the exit to retry
      log.destroy();
      resolve();
    };
    const waited = setTimeout(done, withinMs);
    log.once('close', done);
    log.once('error', done);
    log.end();
  });
}
