/**
 * How every tool is defined: its input is exactly the arguments it declares.
 * An argument a tool does not take is refused with its name, never dropped:
 * whoever passes a filter the tool does not have must not read the unfiltered
 * answer as the filtered one.
 *
 * And each says what it does to what it touches: what only reads runs without
 * asking, and what changes or removes something is asked about first, by an
 * agent's client as by the assistant.
 */

import { z } from 'zod';
import { about } from '../connection.js';
import type { TextResult } from './result.js';

/** What a tool does to what it touches: nothing (it reads), a change that can be taken back or added to, or a removal. */
type Effect = 'reads' | 'writes' | 'removes';

/** The role a tool's caller needs on the server. */
export type ToolRole = 'viewer' | 'analyst' | 'admin';

/** Where a tool works and what it does there. */
export interface ToolNature {
  readonly where: 'this machine' | 'server';
  readonly effect: Effect;
  readonly role?: ToolRole;
  /** It is about one project of the server, which its caller may name. */
  readonly ofProject?: true;
  /** It can ask something of a service beyond this machine and the Recurrsive server: a language model, an advisory database, a webhook's address. */
  readonly reachesOut: boolean;
}

/** A tool that runs the engine, or reads what it found, in this process. */
export const onThisMachine = (effect: Effect = 'reads', reach?: 'reaches out'): ToolNature => ({ where: 'this machine', effect, reachesOut: reach !== undefined });

/** A tool that asks the Recurrsive server about its workspace. */
export const onServer = (role: ToolRole, effect: Effect = 'reads', reach?: 'reaches out'): ToolNature => ({ where: 'server', role, effect, reachesOut: reach !== undefined });

/** A tool that asks the Recurrsive server about one of its projects. */
export const ofProject = (role: ToolRole, effect: Effect = 'reads', reach?: 'reaches out'): ToolNature => ({ where: 'server', role, effect, ofProject: true, reachesOut: reach !== undefined });

/** A tool, whoever it is offered to. */
export interface Tool {
  readonly name: string;
  /** Its name as a person reads it. */
  readonly title: string;
  readonly nature: ToolNature;
  readonly description: string;
  /** What a call of it is, in words a person reads: what it looks at, or what it would do. */
  says(args: unknown): string;
  /** Its arguments; one it does not declare is refused. */
  readonly input: z.ZodType<Record<string, unknown>>;
  /** Its answer to arguments, read against `input` first. */
  run(args: unknown): Promise<TextResult>;
}

/** Where tools are put as they are defined: an MCP server, the list the assistant is given. */
export interface Toolbox {
  add(tool: Tool): void;
}

/** What a description ends with, for whoever may not call it: a viewer may call every other. */
const NEEDS: Readonly<Record<ToolRole, string>> = { viewer: '', analyst: ' Needs the analyst role, or an admin.', admin: ' Needs an admin.' };

/** `compare_analysis_runs` as a person reads it. */
const titleOf = (name: string): string => `${name[0]!.toUpperCase()}${name.slice(1).replaceAll('_', ' ')}`;

/** What was asked for, and what it was narrowed to: `Findings: high, src/db.ts`. */
export const narrowed = (what: string, ...to: ReadonlyArray<string | undefined>): string => {
  const by = to.filter((t) => t !== undefined);
  return by.length > 0 ? `${what}: ${by.join(', ')}` : what;
};

/** How a project is named, in every tool that is about one. */
export const PROJECT = z.string().min(1).optional().describe('The project it is about, by its slug or ID (from list_projects); left out, the one this connection is for, or the server\'s only one');

/**
 * Define a tool that takes the arguments in `shape` and no others.
 *
 * @param box - Where it is put.
 * @param name - The tool's name.
 * @param nature - Where it works and what it does there.
 * @param description - What it does, as whoever may call it is told.
 * @param shape - Its arguments, each a zod schema with a description. One about a project takes `project` as well.
 * @param handler - What it answers for arguments that passed the schema.
 * @param says - What a call with these arguments is, in words a person reads; its title when there is no more to say.
 */
export function defineTool<Shape extends z.ZodRawShape>(
  box: Toolbox,
  name: string,
  nature: ToolNature,
  description: string,
  shape: Shape,
  handler: (args: z.infer<z.ZodObject<Shape>>) => Promise<TextResult>,
  says: (args: z.infer<z.ZodObject<Shape>>) => string = () => titleOf(name),
): void {
  // Strict: a key outside the shape fails the schema, and the schema a client lists says no other is accepted
  const own = z.strictObject(shape);
  const input = nature.ofProject ? own.extend({ project: PROJECT }) : own;
  /** The arguments as its handler takes them, and the project they name. */
  const read = (args: unknown): { project?: string; its: z.infer<z.ZodObject<Shape>> } => {
    if (!nature.ofProject) return { its: own.parse(args) };
    const given: Record<string, unknown> = input.parse(args);
    const { project, ...rest } = given;
    return { its: own.parse(rest), ...(typeof project === 'string' ? { project } : {}) };
  };
  box.add({
    name,
    title: titleOf(name),
    nature,
    description: `${description}${nature.role ? NEEDS[nature.role] : ''}`,
    input,
    says: (args) => says(read(args).its),
    async run(args) {
      const { project, its } = read(args);
      return about(project, () => handler(its));
    },
  });
}
