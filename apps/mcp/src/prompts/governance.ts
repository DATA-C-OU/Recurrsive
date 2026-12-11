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
    'Report on the analysed project\'s gate: whether it passes as it stands, what fails it and why, ' +
    'and what clears it, in the order to work in.',
    {},
    async () => ({
      messages: [
        {
          role: 'user' as const,
          content: {
            type: 'text' as const,
            text: [
              `Please report on the gate of the analysed project.`,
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
              `Only two things clear the gate: a fix the next analysis verifies, or a recorded decision with its reason`,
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
}
