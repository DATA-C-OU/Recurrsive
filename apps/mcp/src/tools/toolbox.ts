/**
 * @module @recurrsive/mcp/tools/toolbox
 *
 * The box this server puts tools in: each is registered with what the
 * protocol lets a client be told of it. Its schema says that no other
 * argument is accepted (`additionalProperties: false`), and its annotations
 * say what it does to what it touches, so that a client can run what only
 * reads without asking, and ask before what changes or removes something.
 *
 * @packageDocumentation
 */

import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { Tool, Toolbox } from '@recurrsive/tools';
import type { z } from 'zod';

/** The keys under which a tool's place and role stand in what a client is shown. */
export const WHERE = 'com.recurrsive/where';
export const ROLE = 'com.recurrsive/role';

/** Where a server's tools are put. */
export const toolboxOf = (server: McpServer): Toolbox => ({
  add({ name, title, nature, description, input, run }: Tool) {
    server.registerTool<z.ZodRawShape, Tool['input']>(name, {
      title,
      description,
      inputSchema: input,
      annotations: { readOnlyHint: nature.effect === 'reads', destructiveHint: nature.effect === 'removes', openWorldHint: nature.reachesOut },
      _meta: { [WHERE]: nature.where, ...(nature.role ? { [ROLE]: nature.role } : {}) },
    }, (args) => run(args));
  },
});
