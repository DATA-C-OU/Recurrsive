/**
 * @module @recurrsive/cli/reference
 *
 * The CLI reference the website publishes, built from the CLI's own help:
 * the same text `--help` prints, read from the registered commands. The
 * website's generator (apps/website/scripts/references.mjs) writes it; a
 * test compares the published copy with it, so the docs cannot drift from
 * the CLI (names, descriptions, options, defaults, and whether a command is
 * local or works against a server).
 */

import type { Command } from 'commander';
import { groupOf, type CommandScope } from './scope.js';

/** One `[usage or flags, description]` row of a help section. */
export type HelpRow = [string, string];

export interface ReferenceCommand {
  /** The command's name with its aliases (`a|b`). */
  name: string;
  usage: string;
  /** What somebody is doing when they reach for it: the heading the help lists it under. */
  group: string;
  /** Whether it works on what `analyze` wrote in the project's directory, or against a server. */
  scope: CommandScope;
  description: string;
  options: HelpRow[];
  subcommands: HelpRow[];
}

export interface CliReference {
  /** Options every command takes (`recurrsive --project <slug> …`). */
  globalOptions: HelpRow[];
  commands: ReferenceCommand[];
}

/** The rows of one section (`Options:`, `Commands:`) of a help text. */
function section(text: string, title: string): HelpRow[] {
  const lines = text.split('\n');
  const start = lines.findIndex((l) => l.startsWith(`${title}:`));
  if (start < 0) return [];
  const rows: HelpRow[] = [];
  for (const line of lines.slice(start + 1)) {
    if (/^\S/.test(line)) break;
    const m = /^ {2}(\S.*?)\s{2,}(\S.*)$/.exec(line);
    if (m) rows.push([m[1]!.trim(), m[2]!.trim()]);
    else if (rows.length > 0 && /^\s{4,}\S/.test(line)) rows[rows.length - 1]![1] += ` ${line.trim()}`;
  }
  return rows;
}

const notHelp = ([first]: HelpRow) => !first.startsWith('-h, --help') && !first.startsWith('help');

/** Build the reference from a program's help, exactly as `--help` prints it. */
export function buildReference(program: Command): CliReference {
  const top = program.helpInformation();
  const commands = [...new Set(program.commands.map((c) => groupOf(c).title))]
    .flatMap((title) => section(top, title))
    .filter(notHelp)
    .map(([usage, description]) => {
      const name = usage.split(/\s/)[0]!;
      const primary = name.split('|')[0]!;
      const command = program.commands.find((c) => c.name() === primary);
      if (!command) throw new Error(`The help lists "${primary}", which is not registered`);
      const text = command.helpInformation();
      return {
        name,
        usage: usage.replace(name, primary),
        group: groupOf(command).title,
        scope: groupOf(command).scope,
        description,
        options: section(text, 'Options').filter(notHelp),
        subcommands: section(text, 'Commands').filter(notHelp).map(([u, d]): HelpRow => [u.replace(' [options]', ''), d]),
      };
    });
  const globalOptions = section(top, 'Options').filter(([flag]) => notHelp([flag, '']) && !flag.startsWith('-V, --version'));
  return { globalOptions, commands };
}
