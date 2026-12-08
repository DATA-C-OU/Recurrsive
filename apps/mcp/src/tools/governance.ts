/**
 * @module @recurrsive/mcp/tools/governance
 *
 * MCP tool definitions for governance and graph snapshots. Local: they work on
 * the analysis run in this process by `analyze_project`.
 *
 * Provides three tools:
 * - `export_snapshot` — Export the knowledge graph as a portable JSON snapshot
 * - `import_snapshot` — Import entities and relationships from a snapshot file
 * - `evaluate_policies` — Evaluate opportunities against active policy rules
 *
 * @packageDocumentation
 */

import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { exportGraphSnapshot, importGraphSnapshot, isSnapshotRefusal } from '@recurrsive/graph';
import { PolicyEngine, BUILTIN_POLICIES } from '@recurrsive/policy';
import { CLOSED_STATUSES } from '@recurrsive/opportunities';
import { state } from '../state.js';

// ---------------------------------------------------------------------------
// Tool Registration
// ---------------------------------------------------------------------------

/**
 * Register all governance tools with the MCP server.
 *
 * @param server - The MCP server instance to register tools on.
 */
export function registerGovernanceTools(server: McpServer): void {
  // ── export_snapshot ──────────────────────────────────────────────────────

  server.tool(
    'export_snapshot',
    'Export the knowledge graph as a portable JSON snapshot. ' +
    'Returns a full dump of all entities, relationships, and graph stats ' +
    'that can be saved and later re-imported.',
    {},
    async () => {
      try {
        if (!state.isInitialized()) {
          return {
            content: [{
              type: 'text' as const,
              text: 'No analysis has been run yet. Use the "analyze_project" tool first.',
            }],
          };
        }

        // The one snapshot format (`@recurrsive/graph`): the server and the CLI write and read the same file
        const snapshot = await exportGraphSnapshot(state.getGraph(), state.getProjectPath());

        return {
          content: [{
            type: 'text' as const,
            text: JSON.stringify(snapshot, null, 2),
          }],
        };
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        return {
          content: [{ type: 'text' as const, text: `Failed to export snapshot: ${message}` }],
          isError: true,
        };
      }
    },
  );

  // ── import_snapshot ──────────────────────────────────────────────────────

  server.tool(
    'import_snapshot',
    'Import entities and relationships from a previously exported snapshot ' +
    'file into the knowledge graph. Upserts all records from the snapshot.',
    {
      snapshot_path: z
        .string()
        .describe('Absolute path to the snapshot JSON file to import'),
    },
    async ({ snapshot_path }) => {
      try {
        if (!state.isInitialized()) {
          return {
            content: [{
              type: 'text' as const,
              text: 'No analysis has been run yet. Use the "analyze_project" tool first to initialize the graph.',
            }],
          };
        }

        // Validate that snapshot_path is within the project directory
        const resolvedPath = path.resolve(snapshot_path);
        const projectPath = state.getProjectPath();
        if (projectPath && !resolvedPath.startsWith(path.resolve(projectPath))) {
          return {
            content: [{ type: 'text' as const, text: 'Error: snapshot_path must be within the project directory' }],
            isError: true,
          };
        }

        // Read and parse the snapshot file
        let raw: string;
        try {
          raw = await fs.readFile(snapshot_path, 'utf-8');
        } catch (readErr) {
          const readMsg = readErr instanceof Error ? readErr.message : String(readErr);
          return {
            content: [{
              type: 'text' as const,
              text: `Failed to read snapshot file: ${readMsg}`,
            }],
            isError: true,
          };
        }

        let data: unknown;
        try {
          data = JSON.parse(raw);
        } catch {
          return {
            content: [{
              type: 'text' as const,
              text: 'Invalid JSON in snapshot file.',
            }],
            isError: true,
          };
        }

        // Checked whole (its lists, their size, every record against the graph's schema), then written in one transaction
        const imported = await importGraphSnapshot(state.getGraph(), data);
        if (isSnapshotRefusal(imported)) {
          return {
            content: [{ type: 'text' as const, text: `Invalid snapshot: ${imported.message}` }],
            isError: true,
          };
        }

        const result = {
          message: 'Snapshot imported successfully',
          entities_imported: imported.entities,
          relationships_imported: imported.relationships,
          source_version: imported.source_version,
          source_project: imported.source_project,
          exported_at: imported.exported_at,
        };

        return {
          content: [{
            type: 'text' as const,
            text: JSON.stringify(result, null, 2),
          }],
        };
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        return {
          content: [{ type: 'text' as const, text: `Failed to import snapshot: ${message}` }],
          isError: true,
        };
      }
    },
  );

  // ── evaluate_policies ───────────────────────────────────────────────────

  server.tool(
    'evaluate_policies',
    'Evaluate the open opportunities against the built-in policy rules. ' +
    'A report: which pass every policy, which a rule blocks or wants approved, and which pass with a warning. ' +
    'Nothing is prevented by it and nobody is asked to approve.',
    {
      opportunity_ids: z
        .array(z.string())
        .optional()
        .describe(
          'Optional list of opportunity UUIDs to evaluate. ' +
          'If omitted, evaluates the open opportunities.',
        ),
    },
    async ({ opportunity_ids }) => {
      try {
        if (!state.isInitialized()) {
          return {
            content: [{
              type: 'text' as const,
              text: 'No analysis has been run yet. Use the "analyze_project" tool first.',
            }],
          };
        }

        const engine = new PolicyEngine(BUILTIN_POLICIES);
        const manager = state.getOpportunities();
        const allOpportunities = manager.list();

        // Filter if specific IDs are requested
        // The ones asked for; otherwise the open ones (a fixed or rejected opportunity is nobody's to approve or block)
        const opportunities = opportunity_ids
          ? allOpportunities.filter((o) => opportunity_ids.includes(o.id))
          : allOpportunities.filter((o) => !CLOSED_STATUSES.has(o.status));

        if (opportunities.length === 0) {
          return {
            content: [{
              type: 'text' as const,
              text: opportunity_ids
                ? 'No opportunities found matching the specified IDs.'
                : 'No open opportunities to evaluate.',
            }],
          };
        }

        const results = opportunities.map((opp) => {
          const result = engine.passes(opp);
          return {
            opportunity_id: opp.id,
            opportunity_title: opp.title,
            passed: result.passed,
            action: result.effectiveAction,
            violations: result.violations.map((v) => ({
              rule_id: v.rule_id,
              action: v.action,
              message: v.message,
            })),
            warnings: result.warnings.map((w) => ({
              rule_id: w.rule_id,
              message: w.message,
            })),
          };
        });

        const passed = results.filter((r) => r.passed).length;
        const blocked = results.filter((r) => r.action === 'block').length;
        const needsApproval = results.filter((r) => r.action === 'require_approval').length;
        const warned = results.filter((r) => r.action === 'warn').length;

        const report = {
          results,
          summary: {
            total: results.length,
            passed,
            blocked,
            needs_approval: needsApproval,
            warned,
            compliance_rate: results.length > 0
              ? Math.round((passed / results.length) * 100)
              : 100,
          },
          policy_sets_active: engine.getPolicies().filter((ps) => ps.enabled).length,
        };

        return {
          content: [{
            type: 'text' as const,
            text: JSON.stringify(report, null, 2),
          }],
        };
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        return {
          content: [{ type: 'text' as const, text: `Policy evaluation failed: ${message}` }],
          isError: true,
        };
      }
    },
  );
}
