/**
 * @module @recurrsive/cli
 *
 * Main CLI program setup for Recurrsive.
 *
 * Creates a Commander.js program with all registered commands:
 * - `init` — Initialize Recurrsive in a project
 * - `analyze` — Run the full analysis pipeline
 * - `opportunities` — View and manage opportunities
 * - `graph` — Explore the knowledge graph
 * - `timeline` — Show intelligence timeline
 * - `health` — Show project health score
 * - `report` — Generate reports from analysis results
 * - `config` — View, validate, and inspect configuration
 * - `search` — Search the knowledge graph
 * - `snapshot` — Export and import knowledge graph snapshots
 * - `gate` — Whether the project passes its gate (exit code 2 when it does not)
 * - `change` — What the working tree's change does against its base (exit code 2 when it does not pass)
 * - `webhooks` — Manage webhook integrations
 * - `notifications` — Manage notification channels
 * - `batch` — Run batch analysis on multiple projects
 * - `audit` — View and search the audit trail
 * - `analytics` — View analytics summaries and categories
 * - `comparisons` — Compare analysis runs side-by-side
 * - `export` — Export analysis data
 * - `projects` — Multi-project management
 * - `login` — Authenticate with the server
 * - `logout` — Remove saved credentials
 * - `whoami` — Show current user
 *
 * @packageDocumentation
 */

import { Command } from 'commander';
import { VERSION } from '@recurrsive/core';
import {
  registerInitCommand,
  registerAnalyzeCommand,
  registerOpportunitiesCommand,
  registerGraphCommand,
  registerTimelineCommand,
  registerHealthCommand,
  registerReportCommand,
  registerConfigCommand,
  registerSearchCommand,
  registerSnapshotCommand,
  registerGateCommand,
  registerChangeCommand,
  registerWebhooksCommand,
} from './commands/index.js';
import { registerNotificationsCommand } from './commands/notifications.js';
import { registerBatchCommand } from './commands/batch.js';
import { registerAuditCommand } from './commands/audit.js';
import { registerAnalyticsCommand } from './commands/analytics.js';
import { registerComparisonsCommand } from './commands/comparisons.js';
import { registerExportCommand } from './commands/export.js';
import { registerProjectsCommand } from './commands/projects.js';
import { registerLoginCommand } from './commands/login.js';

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
    .option('--project <id-or-slug>', 'server commands: the project to read, by id or slug (required once the server has several; or set RECURRSIVE_PROJECT)')
    .hook('preAction', (command) => {
      const project = command.opts<{ project?: string }>().project;
      if (project) process.env['RECURRSIVE_PROJECT'] = project;
    });

  // Register all commands
  registerInitCommand(program);
  registerAnalyzeCommand(program);
  registerOpportunitiesCommand(program);
  registerGraphCommand(program);
  registerTimelineCommand(program);
  registerHealthCommand(program);
  registerReportCommand(program);
  registerConfigCommand(program);
  registerSearchCommand(program);
  registerSnapshotCommand(program);
  registerGateCommand(program);
  registerChangeCommand(program);
  registerWebhooksCommand(program);
  registerNotificationsCommand(program);
  registerBatchCommand(program);
  registerAuditCommand(program);
  registerAnalyticsCommand(program);
  registerComparisonsCommand(program);
  registerExportCommand(program);
  registerProjectsCommand(program);
  registerLoginCommand(program);

  return program;
}
