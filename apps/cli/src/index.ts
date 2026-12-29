/**
 * @module @recurrsive/cli
 *
 * The program: its commands, each registered in the group its help lists it
 * under ({@link GROUPS}).
 *
 * @packageDocumentation
 */

import { Command } from 'commander';
import { VERSION } from '@recurrsive/core';
import * as commands from './commands/index.js';
import { registerAs, type CommandGroup } from './scope.js';

/**
 * The commands by what somebody is doing, in the order they do it, and within
 * a group in the order they are needed. The help lists them so, and so does
 * the website's reference. Those that work on what `analyze` wrote here come
 * before those that ask a server.
 */
const GROUPS: readonly CommandGroup[] = [
  { title: 'Start here', scope: 'local', register: [commands.registerInitCommand, commands.registerAnalyzeCommand, commands.registerNextCommand] },
  { title: 'Decide and fix', scope: 'local', register: [commands.registerOpportunitiesCommand, commands.registerFindingsCommand, commands.registerFixCommand, commands.registerChangeCommand, commands.registerGateCommand] },
  { title: 'Understand the project', scope: 'local', register: [commands.registerHealthCommand, commands.registerTimelineCommand, commands.registerGraphCommand, commands.registerSearchCommand] },
  { title: 'Reports and settings', scope: 'local', register: [commands.registerReportCommand, commands.registerRulesCommand, commands.registerConfigCommand] },
  { title: 'Work with your server', scope: 'server', register: [commands.registerLoginCommand, commands.registerProjectsCommand, commands.registerAskCommand, commands.registerAnalysesCommand, commands.registerWebhooksCommand, commands.registerAuditCommand] },
];

/**
 * Create the Recurrsive CLI program with all commands registered.
 *
 * @returns A configured Commander.js {@link Command} instance.
 *
 * @example
 * ```ts
 * import { createProgram } from '@recurrsive/cli';
 *
 * const program = createProgram();
 * await program.parseAsync(process.argv);
 * ```
 */
export function createProgram(): Command {
  const program = new Command();

  program
    .name('recurrsive')
    .description('Engineering intelligence for your codebase: analyze a repository, rank opportunities, and track what later analyses detect')
    .version(VERSION)
    .option('--project <id-or-slug>', 'server commands: the project to read, by id or slug (default: the only one, or that of the repository you are in; or set RECURRSIVE_PROJECT)')
    .hook('preAction', (command) => {
      const project = command.opts<{ project?: string }>().project;
      if (project) process.env['RECURRSIVE_PROJECT'] = project;
    });

  for (const group of GROUPS) registerAs(program, group);

  return program;
}
