/**
 * @module @recurrsive/cli/scope
 *
 * Where a command works: on what `recurrsive analyze` wrote in the
 * project's directory (`local`), or against a Recurrsive server (`server`).
 * Said once, where the command is registered, and read by whatever lists
 * the commands (the reference the website publishes), so no list of names
 * is kept beside the CLI.
 */

import type { Command } from 'commander';

export type CommandScope = 'local' | 'server';

const scopes = new WeakMap<Command, CommandScope>();

/** Register commands on the program, each marked with where it works. */
export function registerAs(scope: CommandScope, program: Command, registrations: ReadonlyArray<(program: Command) => void>): void {
  for (const register of registrations) {
    const before = new Set(program.commands);
    register(program);
    for (const command of program.commands) if (!before.has(command)) scopes.set(command, scope);
  }
}

/** Where a registered command works; a command registered outside {@link registerAs} has none, which is an error to list. */
export function scopeOf(command: Command): CommandScope {
  const scope = scopes.get(command);
  if (!scope) throw new Error(`The command "${command.name()}" does not say whether it is local or works against a server`);
  return scope;
}
