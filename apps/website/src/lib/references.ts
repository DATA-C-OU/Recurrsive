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

/** What an operation answers with one status. */
export interface Answer {
  status: number;
  /** The kinds of content it may be; none when there is nothing in it. */
  media: string[];
  /** What it holds when that is not an object said field by field: a shape's name, or `file`. */
  holds?: string;
  fields: Field[];
  /** Of a refusal: the reasons it may give in `code`. */
  codes: string[];
}

/** A shape that answers are made of. */
export interface Shape {
  name: string;
  says?: string;
  /** The shapes it has every field of, beside its own. */
  of: string[];
  fields: Field[];
}

/** One operation of the API. */
export interface Operation {
  method: string;
  path: string;
  role: string;
  says: string;
  query: Field[];
  body: Field[];
  answers: Answer[];
}

export const API: ReadonlyArray<{ id: string; name: string; says: string; operations: Operation[] }> = api.areas;
export const SHAPES: readonly Shape[] = api.shapes;
/** What webhooks are sent: the events, and what each form is sent when nobody says. */
export const DELIVERIES: { events: ReadonlyArray<{ event: string; says: string }>; formats: ReadonlyArray<{ format: string; name: string; sends: string }> } = api.deliveries;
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
  /** What somebody is doing when they reach for it: the heading its help lists it under. */
  group: string;
  /** `local`: on what an analysis left in a directory; otherwise against a server. */
  scope: string;
  description: string;
  options: string[][];
  subcommands: string[][];
}

export const COMMANDS: { commands: Command[]; globalOptions: string[][] } = commands;
