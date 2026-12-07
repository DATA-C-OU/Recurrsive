/**
 * @module @recurrsive/cli/api-errors
 *
 * Uniform reporting of server API failures for CLI commands.
 *
 * @packageDocumentation
 */

import { describeApiError } from './config.js';
import { error } from './output/terminal.js';

/**
 * Print `"<action>: <status + server message + hint>"` to stderr and mark the
 * process as failed (exit code 1) without aborting pending output.
 *
 * @param action - What was being attempted, e.g. "Could not list webhooks".
 * @param err - The caught error.
 */
export function reportApiError(action: string, err: unknown): void {
  error(`${action}: ${describeApiError(err)}`);
  process.exitCode = 1;
}
