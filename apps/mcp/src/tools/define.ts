/**
 * @module @recurrsive/mcp/tools/define
 *
 * How every tool of this server is registered: its input is exactly the
 * arguments it declares. An argument a tool does not take is refused with
 * its name, never dropped: an agent that passes a filter the tool does not
 * have must not read the unfiltered answer as the filtered one. The schema
 * each client is shown says so too (`additionalProperties: false`).
 *
 * And each says what it does to what it touches, in the protocol's own
 * annotations: a client can then run what only reads without asking, and
 * ask before what changes or removes something.
 *
 * @packageDocumentation
 */

import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import type { TextResult } from './result.js';

/** What a tool does to what it touches: nothing (it reads), a change that can be taken back or added to, or a removal. */
type Effect = 'reads' | 'writes' | 'removes';

/** Where a tool works and what it does there. */
export interface ToolNature {
  readonly where: 'this machine' | 'server';
  readonly effect: Effect;
  /** The role its caller needs on the server. */
  readonly role?: 'viewer' | 'analyst' | 'admin';
  /** It can ask something of a service beyond this machine and the Recurrsive server: a language model, an advisory database, a webhook's address. */
  readonly reachesOut: boolean;
}

/** A tool that runs the engine, or reads what it found, in this process. */
export const onThisMachine = (effect: Effect = 'reads', reach?: 'reaches out'): ToolNature => ({ where: 'this machine', effect, reachesOut: reach !== undefined });

/** A tool that asks the Recurrsive server, as the owner of the key. */
export const onServer = (role: NonNullable<ToolNature['role']>, effect: Effect = 'reads', reach?: 'reaches out'): ToolNature => ({ where: 'server', role, effect, reachesOut: reach !== undefined });

/** The keys under which a tool's place and role stand in what a client is shown. */
export const WHERE = 'com.recurrsive/where';
export const ROLE = 'com.recurrsive/role';

/** `compare_analysis_runs` as a person reads it. */
const titleOf = (name: string): string => `${name[0]!.toUpperCase()}${name.slice(1).replaceAll('_', ' ')}`;

/**
 * Register a tool that takes the arguments in `shape` and no others.
 *
 * @param server - The MCP server instance.
 * @param name - The tool's name.
 * @param nature - Where it works and what it does there.
 * @param description - What it does, as a client is shown it.
 * @param shape - Its arguments, each a zod schema with a description.
 * @param handler - What it answers for arguments that passed the schema.
 */
export function defineTool<Shape extends z.ZodRawShape>(
  server: McpServer,
  name: string,
  nature: ToolNature,
  description: string,
  shape: Shape,
  handler: (args: z.infer<z.ZodObject<Shape>>) => Promise<TextResult>,
): void {
  // Strict: a key outside the shape fails the schema, and the schema a client lists says no other is accepted
  const input: z.ZodType<z.infer<z.ZodObject<Shape>>> = z.strictObject(shape);
  server.registerTool<z.ZodRawShape, typeof input>(name, {
    title: titleOf(name),
    description,
    inputSchema: input,
    annotations: { readOnlyHint: nature.effect === 'reads', destructiveHint: nature.effect === 'removes', openWorldHint: nature.reachesOut },
    _meta: { [WHERE]: nature.where, ...(nature.role ? { [ROLE]: nature.role } : {}) },
  }, (args) => handler(args));
}
