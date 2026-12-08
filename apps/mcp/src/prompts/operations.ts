/**
 * @module @recurrsive/mcp/prompts/operations
 *
 * Operations-focused MCP prompt templates for Recurrsive.
 *
 * Prompts provide reusable templates that AI assistants can use to
 * guide conversations about operational workflows:
 *
 * - `batch_analysis_plan` — Create a batch analysis plan for multiple projects
 * - `audit_review` — Review recent audit trail events and identify patterns
 *
 * @packageDocumentation
 */

import { plural } from '@recurrsive/core';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';

// ---------------------------------------------------------------------------
// Prompt Registration
// ---------------------------------------------------------------------------

/**
 * Register all operations prompt templates with the server.
 *
 * @param server - The MCP server instance to register prompts on.
 */
export function registerOperationsPrompts(server: McpServer): void {
  // ── batch_analysis_plan ────────────────────────────────────────────────

  server.prompt(
    'batch_analysis_plan',
    'Create a batch analysis plan for multiple projects on a Recurrsive server. ' +
    'Helps order and split a project portfolio into batches the server ' +
    'analyses one project at a time.',
    {
      project_count: z
        .string()
        .describe('The number of projects to include in the batch analysis plan.'),
    },
    async ({ project_count }) => {
      const count = parseInt(project_count, 10) || 1;

      return {
        messages: [
          {
            role: 'user' as const,
            content: {
              type: 'text' as const,
              text: [
                `Please help me create a batch analysis plan for **${plural(count, 'project')}**.`,
                ``,
                `I need a structured strategy for analyzing multiple projects efficiently.`,
                ``,
                `## 1. Project Inventory`,
                `Help me catalog the ${plural(count, 'project')} with:`,
                `- Project name and repository path`,
                `- Estimated codebase size (S/M/L/XL)`,
                `- Last analysis date (if any)`,
                `- Priority level (critical, high, normal, low)`,
                ``,
                `## 2. Analysis Ordering`,
                `Recommend the optimal order for analysis based on:`,
                `- Priority and business criticality`,
                `- Dependency relationships between projects`,
                `- Estimated analysis duration`,
                `- Resource availability`,
                ``,
                `## 3. Batches`,
                `The server analyses a batch's projects one after another (no parallel runs), at most 10 per batch.`,
                `Split the projects into batches in priority order and estimate each batch's time from the project sizes.`,
                `Each path must be a directory on the server's machine, under a directory the server allows `,
                `(RECURRSIVE_ALLOWED_PATHS).`,
                ``,
                `## 4. Execution and Monitoring`,
                `- A project that fails is reported with its error, and the batch continues with the next one.`,
                `- Poll each batch with \`get_batch_status\` until it is completed, partial or failed.`,
                `- Each directory becomes its own project with its own results: \`get_timeline\`, `,
                `  \`search_codebase\` and \`export_report\` read the one RECURRSIVE_PROJECT names (see \`list_projects\`).`,
                ``,
                `## 5. Post-Analysis`,
                `After the batches complete:`,
                `- Rank the projects with \`compare_project_health\` and list them with \`list_projects\``,
                `- List the projects that failed, with the reason, and what to change before analysing them again`,
                ``,
                `Use the \`start_batch_analysis\` and \`get_batch_status\` tools `,
                `to execute and monitor the batch analysis.`,
              ].join('\n'),
            },
          },
        ],
      };
    },
  );

  // ── audit_review ──────────────────────────────────────────────────────

  server.prompt(
    'audit_review',
    'Review the Recurrsive server\'s recent audit trail and identify patterns: ' +
    'who did what through the API, failures, refused requests and unusual activity.',
    {},
    async () => {
      return {
        messages: [
          {
            role: 'user' as const,
            content: {
              type: 'text' as const,
              text: [
                `Please review the recent audit trail of the Recurrsive server and identify patterns.`,
                ``,
                `Use the \`get_audit_events\` tool (it needs an admin's credentials). Each event is one API request: `,
                `time, user ID and role, method, path, status code, action class (read, write, delete, auth, admin), `,
                `duration, client IP and client (User-Agent). Filter by action, method, status class or user.`,
                ``,
                `## 1. Activity Summary`,
                `- Total events in the period reviewed, and the period itself`,
                `- Breakdown by action class and by user`,
                `- Which clients made the requests (dashboard, CLI, MCP, scripts)`,
                `- Peak activity times`,
                ``,
                `## 2. Failures and Refusals`,
                `- Requests refused with 401 (no or invalid credentials) and 403 (role too low), by user and client`,
                `- Server errors (5xx) and the paths they occurred on`,
                `- Repeated failures from the same user or address`,
                ``,
                `## 3. Sensitive Changes`,
                `List the requests that changed access or configuration: users, invites, API keys, sessions, `,
                `webhooks, repository tokens, rules and configuration (the admin and write action classes).`,
                ``,
                `## 4. Anomalies`,
                `- Unusual volumes, times or sources`,
                `- Clients or users that do not usually act on these paths`,
                ``,
                `## 5. Recommendations`,
                `Recommend follow-ups for anything that looks wrong, and say which events support each one.`,
                `State the limits of the review: the audit log records API requests, not what happened inside them.`,
              ].join('\n'),
            },
          },
        ],
      };
    },
  );
}
