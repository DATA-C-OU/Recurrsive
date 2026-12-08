/**
 * @module @recurrsive/mcp/tools/define
 *
 * How every tool of this server is registered: its input is exactly the
 * arguments it declares. An argument a tool does not take is refused with
 * its name, never dropped: an agent that passes a filter the tool does not
 * have must not read the unfiltered answer as the filtered one. The schema
 * each client is shown says so too (`additionalProperties: false`).
 *
 * @packageDocumentation
 */

import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import type { TextResult } from './result.js';

/**
 * Register a tool that takes the arguments in `shape` and no others.
 *
 * @param server - The MCP server instance.
 * @param name - The tool's name.
 * @param description - What it does, as a client is shown it.
 * @param shape - Its arguments, each a zod schema with a description.
 * @param handler - What it answers for arguments that passed the schema.
 */
export function defineTool<Shape extends z.ZodRawShape>(
  server: McpServer,
  name: string,
  description: string,
  shape: Shape,
  handler: (args: z.infer<z.ZodObject<Shape>>) => Promise<TextResult>,
): void {
  // Strict: a key outside the shape fails the schema, and the schema a client lists says no other is accepted
  const input: z.ZodType<z.infer<z.ZodObject<Shape>>> = z.strictObject(shape);
  server.registerTool<z.ZodRawShape, typeof input>(name, { description, inputSchema: input }, (args) => handler(args));
}
