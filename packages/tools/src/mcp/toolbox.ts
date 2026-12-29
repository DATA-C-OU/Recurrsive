/**
 * @module tools/mcp/toolbox
 *
 * The box an MCP server puts tools in: each is registered with what the
 * protocol lets a client be told of it. Its schema says that no other
 * argument is accepted (`additionalProperties: false`), and its annotations
 * say what it does to what it touches, so that a client can run what only
 * reads without asking, and ask before what changes or removes something.
 *
 * @packageDocumentation
 */

import type { McpServer } from '@modelcontextprotocol/server';
import type { Tool, Toolbox } from '../tools/define.js';
import { PRODUCT } from '#core';

/** The keys under which a tool's place and role stand in what a client is shown. */
export const WHERE = `${PRODUCT.vendor}/where`;
export const ROLE = `${PRODUCT.vendor}/role`;

/** Where a server's tools are put. */
export const toolboxOf = (server: McpServer): Toolbox => ({
  add({ name, title, nature, description, input, run }: Tool) {
    server.registerTool(name, {
      title,
      description,
      inputSchema: input,
      annotations: { readOnlyHint: nature.effect === 'reads', destructiveHint: nature.effect === 'removes', openWorldHint: nature.reachesOut },
      _meta: { [WHERE]: nature.where, ...(nature.role ? { [ROLE]: nature.role } : {}) },
    }, (args) => run(args));
  },
});
