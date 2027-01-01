/**
 * @module cli/commands/mcp
 *
 * `mcp`: the whole of it for a coding agent on this computer, over standard
 * input and output. The agent starts it; whoever installed the command line
 * has nothing else to install.
 *
 * @packageDocumentation
 */

import type { Command } from 'commander';
import { PRODUCT } from '#core';

/** Register the `mcp` command on the Commander program. */
export function registerMcpCommand(program: Command): void {
  program
    .command('mcp')
    .description(`Give a coding agent on this computer all of it, over the Model Context Protocol: the agent starts this itself (claude mcp add ${PRODUCT.id} -- ${PRODUCT.command} mcp)`)
    .action(async () => {
      const { startServer } = await import('#mcp');
      startServer();
    });
}
