/**
 * @module @recurrsive/mcp/prompts/governance
 *
 * Governance-focused MCP prompt templates for Recurrsive.
 *
 * Prompts provide reusable templates that AI assistants can use to
 * guide conversations about a project's gate:
 *
 * - `gate_report` — Whether the project passes its gate, what fails it and what clears it
 *
 * @packageDocumentation
 */

import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';

// ---------------------------------------------------------------------------
// Prompt Registration
// ---------------------------------------------------------------------------

/**
 * Register all governance prompt templates with the server.
 *
 * @param server - The MCP server instance to register prompts on.
 */
export function registerGovernancePrompts(server: McpServer): void {
  // ── gate_report ───────────────────────────────────────────────────────

  server.prompt(
    'gate_report',
    'Report on the analyzed project\'s gate: whether it passes as it stands, what fails it and why, ' +
    'and what clears it, in the order to work in.',
    {},
    async () => ({
      messages: [
        {
          role: 'user' as const,
          content: {
            type: 'text' as const,
            text: [
              `Please report on the gate of the analyzed project.`,
              ``,
              `The gate reads the project's open opportunities: one at or above the failing threshold fails it, one at or `,
              `above the warning threshold warns. The thresholds are the project's own (\`gate\` in its .recurrsive/config.json) `,
              `or the defaults (fail on high, warn on medium).`,
              ``,
              `Structure your report as follows:`,
              ``,
              `## 1. The verdict`,
              `Use the \`check_gate\` tool (\`get_gate\` for a project on a Recurrsive server).`,
              `Say whether the gate passes, which rules are in force and where they come from. If the tool names`,
              `rules that could not be read, or a rule that does not exist, say so first: it is the first thing to fix.`,
              ``,
              `## 2. What fails it`,
              `For each opportunity that fails the gate, in the order given (rank order), use \`get_opportunity_detail\`:`,
              `- What the problem is and where (files and lines)`,
              `- Why it matters, and what judged it (the project's threshold, its category's or its rule's)`,
              `- The recommended fix and its effort`,
              ``,
              `## 3. What warns`,
              `List the opportunities the gate warns about, briefly: they do not fail it today.`,
              ``,
              `## 4. What clears it`,
              `Only two things clear the gate: a tracked change after which the original rule no longer reports the issue (rule-level validation), or a recorded decision with its reason`,
              `(the finding is accepted, or is wrong here). For each failing opportunity say which of the two fits, and why.`,
              `Do not propose loosening the thresholds unless you are asked to.`,
              ``,
              `## 5. The order to work in`,
              `A short, numbered list: what to do first to make the gate pass.`,
            ].join('\n'),
          },
        },
      ],
    }),
  );

  // ── fix_opportunity ───────────────────────────────────────────────────

  server.prompt(
    'fix_opportunity',
    'Work one opportunity of the analyzed project through a reviewed change: read it, change the code, and check after every edit ' +
    'what the change does (check_change). Then mark it implemented and analyze again: the same rule’s later result is rule-level evidence, ' +
    'not proof of functional correctness. Keep tests and human review in the loop; do not introduce anything the gate fails on.',
    { opportunity_id: z.string().optional().describe('The opportunity to work (default: the highest-ranked open one)') },
    async ({ opportunity_id }) => ({
      messages: [
        {
          role: 'user' as const,
          content: {
            type: 'text' as const,
            text: [
              opportunity_id
                ? `Please address the opportunity ${opportunity_id} of the analyzed project, run its tests, and report the evidence and limits before you stop.`
                : `Please address the highest-ranked open opportunity of the analyzed project (the first that \`get_opportunities\` lists), run its tests, and report the evidence and limits before you stop.`,
              ``,
              `## 1. Understand it`,
              `Use \`get_opportunity_detail\`: the problem, each place it is (files and lines), why it matters and the`,
              `recommended fix. Read the code at those places before you change anything. If you find the finding is wrong`,
              `here, stop and say why: it is decided as a false positive, with that reason, not suppressed to pass.`,
              ``,
              `When the team keeps this project on a Recurrsive server (\`list_server_opportunities\` answers), the opportunity`,
              `has the same id there, and the decision belongs there: take it on with \`decide_opportunity\` (\`accepted\`, with`,
              `why) before you change the code, so a later analysis can record its rule-level outcome and a tracked project opens its issue. A`,
              `finding that is wrong here is recorded there as \`rejected\` with \`false_positive: true\` and the reason, and`,
              `the code is left alone.`,
              ``,
              `## 2. Change the code`,
              `Make the smallest change that removes the problem where it is, in the project's own style. Do not add a`,
              `\`recurrsive-ignore\` comment to make a finding go away: a suppression is a decision, and the change report`,
              `counts it as one, never as a fix.`,
              ``,
              `## 3. Check what the change does, after every edit`,
              `Use \`check_change\` with the project's path. Keep editing until:`,
              `- the opportunity's findings are in \`fixed\` (fewer occurrences count as progress, not as done);`,
              `- nothing in \`introduced\` fails the gate, and what warns is justified or fixed too;`,
              `- the verdict is \`pass\`.`,
              `A finding in \`noLongerAssessed\` was not fixed: its rule can no longer see it. Do not report it as fixed.`,
              ``,
              `## 4. Run the project's tests`,
              `Run the tests the project has. A fix that breaks them is not done.`,
              ``,
              `## 5. Report`,
              `What you changed and why, the \`check_change\` summary as it stands, and the tests you ran. Say that the next`,
              `analysis records rule-level validation only when the opportunity's original rule meets its verification condition. For history-based rules, follow the validation plan rather than assuming the next analysis is sufficient. This is not proof of functional correctness; tests and review still matter.`,
              `On a server, mark it \`implemented\` with \`decide_opportunity\` once the change is pushed.`,
            ].join('\n'),
          },
        },
      ],
    }),
  );
}
