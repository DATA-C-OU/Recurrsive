/**
 * @module @recurrsive/cli/scope
 *
 * What a command is for and where it works: on what `recurrsive analyze`
 * wrote in the project's directory (`local`), or against a Recurrsive server
 * (`server`). Said once, where the command is registered, and read by
 * whatever lists the commands (the help, and the reference the website
 * publishes), so no list of names is kept beside the CLI.
 */

import type { Command } from 'commander';

export type CommandScope = 'local' | 'server';

/** Commands somebody reaches for while doing one thing. */
export interface CommandGroup {
  /** What they are doing: the group's heading in the help and in the reference. */
  readonly title: string;
  readonly scope: CommandScope;
  readonly register: ReadonlyArray<(program: Command) => void>;
}

const groups = new WeakMap<Command, CommandGroup>();

/** Register a group's commands on the program, in their order, each marked with the group. */
export function registerAs(program: Command, group: CommandGroup): void {
  const before = new Set(program.commands);
  program.commandsGroup(`${group.title}:`);
  for (const register of group.register) register(program);
  for (const command of program.commands) if (!before.has(command)) groups.set(command, group);
}

/** The group a registered command is in; a command registered outside {@link registerAs} is in none, which is an error to list. */
export function groupOf(command: Command): CommandGroup {
  const group = groups.get(command);
  if (!group) throw new Error(`The command "${command.name()}" is in no group (registerAs in index.ts)`);
  return group;
}
