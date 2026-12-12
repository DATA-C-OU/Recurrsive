/**
 * @module @recurrsive/mcp/tools/governance
 *
 * MCP tool definitions for graph snapshots and the gate. Local: they work on
 * the analysis run in this process by `analyze_project`.
 *
 * Provides three tools:
 * - `export_snapshot` — Export the knowledge graph as a portable JSON snapshot
 * - `import_snapshot` — Import entities and relationships from a snapshot file
 * - `check_gate` — Whether the project passes its gate as it stands
 *
 * @packageDocumentation
 */

import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { exportGraphSnapshot, importGraphSnapshot, isSnapshotRefusal } from '@recurrsive/graph';
import { describeGateRules, describeGateVerdict } from '@recurrsive/engine';
import { state } from '../state.js';
import { jsonResult, noAnalysisResult } from './result.js';
import { defineTool } from './define.js';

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

  defineTool(

    server,
    'export_snapshot',
    'Export the knowledge graph as a portable JSON snapshot. ' +
    'Returns a full dump of all entities, relationships, and graph stats ' +
    'that can be saved and later re-imported.',
    {},
    async () => {
      try {
        if (!state.isInitialized()) {
          return noAnalysisResult();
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

  defineTool(

    server,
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
          return noAnalysisResult();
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

  // ── check_gate ─────────────────────────────────────────────────────────

  defineTool(

    server,
    'check_gate',
    'Whether the analyzed project passes its gate as it stands: the verdict `recurrsive analyze --gate` exits with. ' +
    'An open opportunity at or above the failing threshold fails it, one at or above the warning threshold warns; ' +
    'the thresholds are the project\'s own (gate in its .recurrsive/config.json) or the defaults (fail on high, warn on medium). ' +
    'Lists what fails it and what warns, each with what judged it. A verified fix or a recorded decision clears it.',
    {},
    async () => {
      if (!state.isInitialized()) return noAnalysisResult();
      const verdict = state.gateVerdict();
      return jsonResult({ summary: describeGateVerdict(verdict), rules_summary: describeGateRules(verdict.in_force), ...verdict });
    },
  );
}
