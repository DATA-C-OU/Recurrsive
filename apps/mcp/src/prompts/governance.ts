/**
 * @module @recurrsive/mcp/prompts/governance
 *
 * Governance-focused MCP prompt templates for Recurrsive.
 *
 * Prompts provide reusable templates that AI assistants can use to
 * guide conversations about governance and compliance:
 *
 * - `gate_report` — Whether the project passes its gate, what fails it and what clears it
 * - `risk_assessment` — Assess project risk based on findings, opportunities and the gate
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

  // ── risk_assessment ───────────────────────────────────────────────────

  server.prompt(
    'risk_assessment',
    'Assess project risk based on findings, opportunities and the gate ' +
    'violations. Provides a comprehensive risk analysis with likelihood, ' +
    'impact, and mitigation strategies.',
    {
      severity_threshold: z
        .string()
        .optional()
        .describe(
          'Minimum severity level to include in the assessment: ' +
          'critical, high, medium, low, info. Defaults to medium.',
        ),
    },
    async ({ severity_threshold }) => {
      const threshold = severity_threshold ?? 'medium';

      let thresholdGuidance: string;
      switch (threshold) {
        case 'critical':
          thresholdGuidance = [
            'Focus exclusively on **critical-severity** risks:',
            '- Existential threats to project delivery or operations',
            '- Active security vulnerabilities being exploited',
            '- Compliance violations with legal consequences',
          ].join('\n');
          break;
        case 'high':
          thresholdGuidance = [
            'Include **high-severity and above** risks:',
            '- Risks that could cause significant project delays',
            '- Security issues with high exploit probability',
            '- Architectural risks threatening system stability',
          ].join('\n');
          break;
        case 'low':
          thresholdGuidance = [
            'Include **low-severity and above** risks:',
            '- Broad risk landscape including minor concerns',
            '- Technical debt items that may compound over time',
            '- Process and workflow inefficiency risks',
          ].join('\n');
          break;
        case 'info':
          thresholdGuidance = [
            'Include **all risks** at every severity level:',
            '- Complete risk inventory including informational items',
            '- Potential future risks based on current patterns',
            '- Opportunity costs and strategic risks',
          ].join('\n');
          break;
        case 'medium':
        default:
          thresholdGuidance = [
            'Include **medium-severity and above** risks:',
            '- All actionable risks from medium to critical',
            '- Technical and operational risks affecting delivery',
            '- Security and compliance risks requiring attention',
          ].join('\n');
          break;
      }

      return {
        messages: [
          {
            role: 'user' as const,
            content: {
              type: 'text' as const,
              text: [
                `Please perform a comprehensive risk assessment of the analyzed project.`,
                ``,
                `**Severity threshold:** ${threshold}`,
                ``,
                thresholdGuidance,
                ``,
                `Structure your assessment as follows:`,
                ``,
                `## 1. Risk Overview`,
                `Summarize the overall risk posture of the project.`,
                `Use \`get_health_score\` for the current health state.`,
                `Use \`list_findings\` to enumerate all findings at or above the threshold.`,
                `Use \`check_gate\` to see whether the project passes its gate and what fails it.`,
                ``,
                `## 2. Risk Inventory`,
                `Categorize all identified risks:`,
                ``,
                `### Technical Risks`,
                `- Architectural weaknesses (from \`query_graph\` analysis)`,
                `- Dependency vulnerabilities (from \`trace_dependency\`)`,
                `- Code quality issues (from \`list_findings\`)`,
                ``,
                `### Security Risks`,
                `- Vulnerabilities and exposure points`,
                `- Authentication and authorization gaps`,
                `- Data protection concerns`,
                `Use \`get_opportunities\` filtered to category "security".`,
                ``,
                `### Operational Risks`,
                `- Reliability and availability concerns`,
                `- Monitoring and observability gaps`,
                `- Deployment and rollback risks`,
                ``,
                `### Compliance Risks`,
                `- What fails the project's gate, from \`check_gate\``,
                `- Regulatory compliance gaps`,
                `- Licensing and legal concerns`,
                ``,
                `## 3. Risk Matrix`,
                `Create a comprehensive risk matrix:`,
                ``,
                `| Risk ID | Description | Category | Likelihood | Impact | Severity | Owner |`,
                `| --- | --- | --- | --- | --- | --- | --- |`,
                ``,
                `## 4. Top 5 Risks`,
                `Deep-dive into the top 5 risks by severity:`,
                `For each risk:`,
                `- Root cause analysis`,
                `- Potential impact scenarios`,
                `- Affected components (use \`get_entity\` and \`analyze_impact\`)`,
                `- Current mitigations in place`,
                `- Recommended additional mitigations`,
                ``,
                `## 5. Mitigation Plan`,
                `Provide a prioritized mitigation plan:`,
                `- **Immediate** (< 1 day): Address critical risks`,
                `- **Short-term** (< 1 week): Reduce high-severity risks`,
                `- **Medium-term** (< 1 month): Systematic risk reduction`,
                `- **Long-term** (< 1 quarter): Strategic risk management`,
                ``,
                `## 6. Risk Monitoring`,
                `Recommend ongoing risk monitoring practices:`,
                `- Key risk indicators (KRIs) to track`,
                `- Automated checks and alerting thresholds`,
                `- Review cadence and escalation procedures`,
              ].join('\n'),
            },
          },
        ],
      };
    },
  );
}
