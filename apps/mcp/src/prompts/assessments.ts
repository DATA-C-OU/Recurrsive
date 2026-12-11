/**
 * @module @recurrsive/mcp/prompts/assessments
 *
 * Additional MCP prompt templates for Recurrsive.
 *
 * Prompts provide reusable templates that AI assistants can use to
 * guide conversations about analysis results:
 *
 * - `architecture_review` — Structured prompt for reviewing system architecture
 * - `security_assessment` — What the analysis found about security, and what it does not check
 *
 * A prompt asks an assistant only for what the tools it names can answer.
 * Templates that asked for reviews the analysis has no data for (cloud
 * costs, compliance, likelihood matrices) were removed: an assistant would
 * have had to make them up.
 *
 * @packageDocumentation
 */

import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';

// ---------------------------------------------------------------------------
// Prompt Registration
// ---------------------------------------------------------------------------

/**
 * Register all assessment prompt templates with the server.
 *
 * @param server - The MCP server instance to register prompts on.
 */
export function registerAssessmentPrompts(server: McpServer): void {
  // ── architecture_review ────────────────────────────────────────────────

  server.prompt(
    'architecture_review',
    'Provides a structured prompt template for reviewing system architecture. ' +
    'Guides the AI through analyzing coupling, modularity, dependency patterns, ' +
    'and architectural anti-patterns using the knowledge graph.',
    {
      focus_area: z
        .string()
        .optional()
        .describe(
          'Optional focus area for the review: coupling, modularity, ' +
          'dependencies, patterns. Defaults to a comprehensive review.',
        ),
    },
    async ({ focus_area }) => {
      let focusGuidance: string;
      switch (focus_area) {
        case 'coupling':
          focusGuidance = [
            'Focus specifically on **coupling analysis**:',
            '- Identify tightly coupled components that change together frequently',
            '- Find entities with high fan-in or fan-out counts',
            '- Look for circular dependencies between modules',
            '- Measure afferent and efferent coupling per module',
            '- Suggest decoupling strategies (interfaces, events, dependency injection)',
          ].join('\n');
          break;
        case 'modularity':
          focusGuidance = [
            'Focus specifically on **modularity assessment**:',
            '- Evaluate the cohesion of each module (are related things grouped together?)',
            '- Identify God classes/modules that handle too many responsibilities',
            '- Check for proper separation of concerns across layers',
            '- Assess package/module boundary clarity',
            '- Suggest module decomposition or consolidation where appropriate',
          ].join('\n');
          break;
        case 'dependencies':
          focusGuidance = [
            'Focus specifically on **dependency analysis**:',
            '- Map the full dependency tree of the project',
            '- Identify deeply nested dependency chains',
            '- Find circular or diamond dependency patterns',
            '- Check for unnecessary transitive dependencies',
            '- Assess dependency freshness and security posture',
            '- Use the `trace_dependency` tool to examine specific chains',
          ].join('\n');
          break;
        case 'patterns':
          focusGuidance = [
            'Focus specifically on **architectural patterns**:',
            '- Identify the dominant architectural patterns in use',
            '- Check for consistency in pattern application across the codebase',
            '- Detect anti-patterns (e.g., big ball of mud, spaghetti architecture)',
            '- Evaluate adherence to SOLID principles',
            '- Assess the maturity of the service/module boundaries',
          ].join('\n');
          break;
        default:
          focusGuidance = [
            'Perform a **comprehensive architecture review** covering:',
            '- Overall architectural style and patterns',
            '- Component coupling and cohesion',
            '- Dependency structure and health',
            '- Modularity and separation of concerns',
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
                `Please perform an architecture review of the analyzed project.`,
                ``,
                focusGuidance,
                ``,
                `Structure your review as follows:`,
                ``,
                `## 1. Architecture Overview`,
                `Describe the current architecture style (monolith, microservices, ` +
                `modular monolith, etc.) and the key structural patterns observed.`,
                `Use the \`query_graph\` tool to explore entity types and relationships.`,
                ``,
                `## 2. Component Analysis`,
                `For each major component/module:`,
                `- Responsibilities and role`,
                `- Fan-in / fan-out (coupling metrics)`,
                `- Cohesion assessment`,
                `Use the \`get_entity\` and \`trace_dependency\` tools for detailed inspection.`,
                ``,
                `## 3. Dependency Health`,
                `Analyze the dependency graph for:`,
                `- Circular dependencies`,
                `- Deep dependency chains`,
                `- Highly coupled clusters`,
                `Use the \`trace_dependency\` and \`analyze_impact\` tools.`,
                ``,
                `## 4. Strengths`,
                `Identify 2-3 architectural strengths and well-designed areas.`,
                ``,
                `## 5. Concerns`,
                `Identify 3-5 architectural concerns, ranked by severity.`,
                `Reference specific opportunities from the analysis where applicable.`,
                `Use the \`get_opportunities\` tool filtered to category "architecture".`,
                ``,
                `## 6. Recommendations`,
                `Provide prioritized recommendations with effort estimates.`,
                `For each recommendation, explain the expected improvement.`,
              ].join('\n'),
            },
          },
        ],
      };
    },
  );

  // ── security_assessment ────────────────────────────────────────────────

  server.prompt(
    'security_assessment',
    'Report what the analysis found about the security of the analysed project: the findings of the ' +
    'security rules, the write endpoints that take input unchecked, and known vulnerabilities of ' +
    'installed packages when the analysis asked for the lookup. Says what the analysis does not check.',
    {},
    async () => {
      return {
        messages: [
          {
            role: 'user' as const,
            content: {
              type: 'text' as const,
              text: [
                `Please report on the security of the analysed project, from what the analysis found.`,
                `Say only what the tools return. Where the analysis does not check something, say that it`,
                `does not; do not fill the gap from general knowledge, and state no likelihood, cost or`,
                `figure the tools did not give.`,
                ``,
                `## 1. What was checked`,
                `Use \`get_health_score\`: it says which rules ran and which did not, and why.`,
                `The security rules look for: request data that reaches a URL the server fetches, a query`,
                `through a client that bypasses access control, SQL, a shell command or HTML; credentials`,
                `committed to the repository; dynamic code evaluation; TLS verification turned off; security`,
                `tokens made with Math.random(); CI actions and container base images not pinned; containers`,
                `that run as root; dependencies without a lockfile.`,
                `They do not review how authentication or sessions are designed, encryption, rate limiting,`,
                `or compliance with any standard. Say so in this section.`,
                ``,
                `## 2. Findings`,
                `Use \`list_findings\` with category "security". For each: what the rule found and where`,
                `(file and line), its severity, and its confidence with the basis the finding states.`,
                `A finding says what the code does; describe a way to exploit it only where the finding's`,
                `own evidence shows the path.`,
                ``,
                `## 3. Endpoints that take input unchecked`,
                `Use \`get_opportunities\` with category "api" and \`query_graph\` for the endpoints: which`,
                `write endpoints the analysis found without input validation.`,
                ``,
                `## 4. Installed packages`,
                `The coverage in \`get_health_score\` says whether an advisory database was asked about the`,
                `installed package versions. If it was, list the findings of the rule`,
                `\`dependency.known-vulnerability\`: the package and version, its advisories, the version that`,
                `fixes them, and how the project reaches the package (the product imports it, only tests do,`,
                `or nothing here does). If it was not, say that known vulnerabilities were not looked up, and`,
                `that \`analyze_project\` asks when its lookup_vulnerabilities argument is true.`,
                ``,
                `## 5. What to do, in order`,
                `Use \`get_opportunities\` with category "security": the open ones in rank order, each with`,
                `its effort estimate (the rule author's estimate, not a measurement) and what validates the`,
                `fix (its rule no longer finds it on the next analysis).`,
              ].join('\n'),
            },
          },
        ],
      };
    },
  );
}
