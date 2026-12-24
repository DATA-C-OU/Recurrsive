/**
 * What each surface of the product offers, as the surface itself says it
 * (scripts/references.mjs writes it; a test beside each surface holds the
 * copy to it).
 */

import api from '@/data/api.json';
import commands from '@/data/commands.json';
import mcp from '@/data/mcp.json';

/** Something a request, a tool or a prompt takes. */
export interface Field {
  name: string;
  /** What values it takes, in words. */
  takes: string;
  required: boolean;
  says?: string;
}

/** One operation of the API. */
export interface Operation {
  method: string;
  path: string;
  role: string;
  says: string;
  query: Field[];
  body: Field[];
}

export const API: ReadonlyArray<{ id: string; name: string; says: string; operations: Operation[] }> = api;
export const OPERATIONS = API.flatMap((a) => a.operations);

/** One tool of the MCP server: where it works, what it does there and the role it needs. */
export interface Tool {
  name: string;
  says: string;
  where: string;
  role?: string;
  does: string;
  takes: Field[];
}

export const MCP: { tools: Tool[]; resources: Array<{ uri: string; says: string }>; prompts: Array<{ name: string; says: string; takes: Field[] }> } = mcp;

/** One command of the CLI, as its help says it. */
export interface Command {
  name: string;
  usage: string;
  scope: string;
  description: string;
  options: string[][];
  subcommands: string[][];
}

export const COMMANDS: { commands: Command[]; globalOptions: string[][] } = commands;
