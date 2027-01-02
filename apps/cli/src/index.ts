/**
 * @module cli
 *
 * The program: its commands, each registered in the group its help lists it
 * under ({@link GROUPS}).
 *
 * @packageDocumentation
 */

import { Command } from 'commander';
import { PRODUCT } from '#core';
import { versionHere } from './version.js';
import * as commands from './commands/index.js';
import { registerAs, type CommandGroup } from './scope.js';

/**
 * The commands by what somebody is doing, in the order they do it, and within
 * a group in the order they are needed. The help lists them so, and so does
 * the website's reference. Those that work on what `analyze` wrote here come
 * before those that ask a server.
 */
const GROUPS: readonly CommandGroup[] = [
  { title: 'Start here', scope: 'local', register: [commands.registerInitCommand, commands.registerAnalyzeCommand, commands.registerNextCommand, commands.registerOpenCommand] },
  { title: 'Decide and fix', scope: 'local', register: [commands.registerOpportunitiesCommand, commands.registerFindingsCommand, commands.registerFixCommand, commands.registerChangeCommand, commands.registerGateCommand] },
  { title: 'Understand the project', scope: 'local', register: [commands.registerHealthCommand, commands.registerTimelineCommand, commands.registerGraphCommand, commands.registerSearchCommand] },
  { title: 'Reports and settings', scope: 'local', register: [commands.registerReportCommand, commands.registerRulesCommand, commands.registerConfigCommand, commands.registerModelCommand] },
  { title: 'Work with your coding agent', scope: 'local', register: [commands.registerMcpCommand] },
  { title: 'Work with your server', scope: 'server', register: [commands.registerLoginCommand, commands.registerProjectsCommand, commands.registerAskCommand, commands.registerAnalysesCommand, commands.registerWebhooksCommand, commands.registerAuditCommand] },
];

/**
 * Create the CLI program with all commands registered.
 *
 * @returns A configured Commander.js {@link Command} instance.
 *
 * @example
 * ```ts
 * import { createProgram } from '#cli';
 *
 * const program = createProgram();
 * await program.parseAsync(process.argv);
 * ```
 */
export function createProgram(): Command {
  const program = new Command();

  program
    .name(PRODUCT.id)
    .description('Engineering intelligence for your codebase: analyze a repository, rank opportunities, and track what later analyses detect')
    .version(versionHere())
    .option('--project <id-or-slug>', `server commands: the project to read, by id or slug (default: the only one, or that of the repository you are in; or set ${PRODUCT.setting('PROJECT')})`)
    .hook('preAction', (command) => {
      const project = command.opts<{ project?: string }>().project;
      if (project) process.env[PRODUCT.setting('PROJECT')] = project;
    });

  for (const group of GROUPS) registerAs(program, group);

  return program;
}
