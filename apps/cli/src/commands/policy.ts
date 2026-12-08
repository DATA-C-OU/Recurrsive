/**
 * @module @recurrsive/cli/commands/policy
 *
 * `recurrsive policy` — Policy compliance check for opportunities.
 *
 * Evaluates opportunities against built-in and custom policy rules,
 * displaying compliance rates and violations.
 *
 * @packageDocumentation
 */

import { plural } from '@recurrsive/core';
import type { Command } from 'commander';
import { PolicyEngine, BUILTIN_POLICIES } from '@recurrsive/policy';
import { CLOSED_STATUSES } from '@recurrsive/opportunities';
import { loadConfig } from '../config/loader.js';
import { loadOpportunityManager, outputDirOf } from '../local/analysis-output.js';
import {
  banner,
  header,
  error,
  info,
  bold,
  cyan,
  green,
  yellow,
  red,
  dim,
  table,
} from '../output/terminal.js';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------


/**
 * Color a compliance rate based on value.
 */
function complianceColor(rate: number): string {
  if (rate >= 90) return green(`${rate}%`);
  if (rate >= 70) return yellow(`${rate}%`);
  return red(`${rate}%`);
}

/**
 * Color an action string.
 */
function actionColor(action: string): string {
  switch (action) {
    case 'block':
      return red(action);
    case 'require_approval':
      return yellow(action);
    case 'warn':
      return yellow(action);
    case 'allow':
      return green(action);
    default:
      return action;
  }
}

// ---------------------------------------------------------------------------
// Command Registration
// ---------------------------------------------------------------------------

/**
 * Register the `policy` command on the Commander program.
 *
 * @param program - The Commander program instance.
 */
export function registerPolicyCommand(program: Command): void {
  const policy = program
    .command('policy')
    .description('Report how the open opportunities fare against the built-in policy rules (a report: nothing is prevented)');

  // ── policy check ────────────────────────────────────────────────────
  policy
    .command('check')
    .description('Evaluate the open opportunities against the policy rules')
    .option('--json', 'Output results as JSON')
    .action(async (options: { json?: boolean }) => {
      try {
        // Load the opportunities written by `recurrsive analyze`
        const { config, projectRoot } = await loadConfig();
        const outputDir = outputDirOf(config, projectRoot);
        const manager = await loadOpportunityManager(outputDir);
        if (!manager) {
          error(`No opportunities.json in ${outputDir}. Run \`recurrsive analyze\` first.`);
          process.exitCode = 1;
          return;
        }
        // Open opportunities: a fixed or rejected one is nobody's to approve or block
        const opportunities = manager.list().filter((o) => !CLOSED_STATUSES.has(o.status));
        if (!options.json) banner();

        // Create policy engine with built-in policies
        const engine = new PolicyEngine(BUILTIN_POLICIES);
        const policies = engine.getPolicies();

        // Evaluate each opportunity
        const results = opportunities.map((opp) => {
          const result = engine.passes(opp);
          return {
            id: opp.id,
            title: opp.title,
            severity: opp.severity,
            passed: result.passed,
            action: result.effectiveAction,
            violations: result.violations.length,
            warnings: result.warnings.length,
          };
        });

        const counts = {
          passed: results.filter((r) => r.passed).length,
          blocked: results.filter((r) => r.action === 'block').length,
          needs_approval: results.filter((r) => r.action === 'require_approval').length,
          warned: results.filter((r) => r.action === 'warn').length,
        };

        if (options.json) {
          const passed = counts.passed;
          console.log(JSON.stringify({
            summary: {
              total: results.length,
              ...counts,
              compliance_rate: results.length > 0
                ? Math.round((passed / results.length) * 100)
                : null,
              policy_sets: policies.length,
            },
            results,
          }, null, 2));
          return;
        }

        header('Policy Compliance Check');

        // Show active policies
        info(`${bold('Active Policy Sets')}: ${cyan(String(policies.length))}`);
        for (const ps of policies) {
          info(`  ${bold(ps.name)} ${dim(`(${plural(ps.rules.length, 'rule')})`)}`);
        }
        console.log();

        if (opportunities.length === 0) {
          info('No open opportunities to evaluate.');
          return;
        }

        // Show results table
        const headers = ['Title', 'Severity', 'Status', 'Action', 'Violations', 'Warnings'];
        const rows = results.map((r) => [
          r.title.length > 40 ? r.title.slice(0, 40) + '…' : r.title,
          r.severity,
          r.action === 'block' ? red('✗ Blocked') : r.action === 'require_approval' ? yellow('! Needs approval') : r.action === 'warn' ? green('✓ Pass, with a warning') : green('✓ Pass'),
          actionColor(r.action),
          r.violations > 0 ? red(String(r.violations)) : dim('0'),
          r.warnings > 0 ? yellow(String(r.warnings)) : dim('0'),
        ]);

        console.log(table(headers, rows));

        // Summary
        console.log();
        const rate = results.length > 0
          ? Math.round((counts.passed / results.length) * 100)
          : 100;

        info(`${bold('Passing every policy')}: ${complianceColor(rate)} of open opportunities`);
        info(`${bold('Open')}: ${results.length}  ` +
          `${bold('Passing')}: ${green(String(counts.passed))} ${dim(`(${counts.warned} with a warning)`)}  ` +
          `${bold('Blocked')}: ${counts.blocked > 0 ? red(String(counts.blocked)) : dim('0')}  ` +
          `${bold('Needs approval')}: ${counts.needs_approval > 0 ? yellow(String(counts.needs_approval)) : dim('0')}`);
        info(dim('A report: nothing is prevented by it, and nobody is asked to approve. To fail a build, use `recurrsive analyze --fail-on <severity>`.'));
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        error(`Policy check failed: ${msg}`);
        process.exitCode = 1;
      }
    });

  // ── policy list ─────────────────────────────────────────────────────
  policy
    .command('list')
    .description('List all active policy sets and their rules')
    .option('--json', 'Output as JSON')
    .action(async (options: { json?: boolean }) => {
      banner();

      const engine = new PolicyEngine(BUILTIN_POLICIES);
      const policies = engine.getPolicies();

      if (options.json) {
        console.log(JSON.stringify(policies, null, 2));
        return;
      }

      header('Active Policy Sets');
      info(`${bold('Total')}: ${cyan(String(policies.length))} policy sets\n`);

      for (const ps of policies) {
        info(`${bold(cyan(ps.name))} ${dim(`[${ps.id}]`)}`);
        info(`  ${ps.description}`);
        info(`  ${bold('Rules')}: ${ps.rules.length}`);

        const ruleHeaders = ['Name', 'Scope', 'Action', 'Condition'];
        const ruleRows = ps.rules.map((r) => [
          r.name,
          r.scope,
          actionColor(r.action),
          r.condition.length > 50
            ? r.condition.slice(0, 50) + '…'
            : r.condition,
        ]);

        console.log(table(ruleHeaders, ruleRows));
        console.log();
      }
    });
}
