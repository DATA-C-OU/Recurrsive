/**
 * @module @recurrsive/mcp/prompts/operations
 *
 * Operations-focused MCP prompt templates for Recurrsive.
 *
 * Prompts provide reusable templates that AI assistants can use to
 * guide conversations about operational workflows:
 *
 * - `audit_review` — Review recent audit trail events and identify patterns
 *
 * @packageDocumentation
 */

import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';

// ---------------------------------------------------------------------------
// Prompt Registration
// ---------------------------------------------------------------------------

/**
 * Register all operations prompt templates with the server.
 *
 * @param server - The MCP server instance to register prompts on.
 */
export function registerOperationsPrompts(server: McpServer): void {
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
                `List the requests that changed access or configuration: accounts, invitations, links to a new password, API keys, sessions, `,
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
