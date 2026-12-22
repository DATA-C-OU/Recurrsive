/**
 * @module @recurrsive/server/routes/snapshots
 *
 * Snapshot export/import routes for persisting and restoring
 * knowledge graph state. Also provides comparison endpoints
 * for diffing analysis runs.
 *
 * @packageDocumentation
 */

import type { FastifyInstance } from 'fastify';
import { sendNoAnalysis } from './errors.js';
import { exportGraphSnapshot, isSnapshotRefusal, type GraphSnapshot } from '@recurrsive/graph';
import { HttpError, projects, projectState } from '../project-states.js';
import { importSnapshot } from '../graph-import.js';
import { authMiddleware } from '../middleware/auth.js';
import { sendInternalError } from '../middleware/error-handler.js';

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

/** Two runs' counts compared: the differences, and one sentence saying them. */
interface ComparisonResult {
  /** Findings of the latest run minus the baseline's. */
  finding_delta: number;
  /** Opportunities of the latest run minus the baseline's. */
  opportunity_delta: number;
  summary: string;
}

// ---------------------------------------------------------------------------
// Route registration
// ---------------------------------------------------------------------------

/**
 * Register snapshot management routes.
 *
 * @param app - Fastify instance.
 */
export async function registerSnapshotRoutes(app: FastifyInstance): Promise<void> {
  /**
   * GET /api/v1/snapshots/export
   *
   * Export the current knowledge graph state as a portable JSON snapshot.
   * Returns a full dump of all entities and relationships with metadata.
   */
  app.get('/api/v1/snapshots/export', { preHandler: [authMiddleware] }, async (request, reply) => {
    const state = await projectState(request);
    if (!state.isInitialized()) {
      return sendNoAnalysis(reply);
    }

    try {
      // The one snapshot format (`@recurrsive/graph`): the CLI and MCP write and read the same file
      const snapshot = await exportGraphSnapshot(state.getGraph(), state.getProjectPath() ?? 'unknown');

      return reply
        .status(200)
        .header('Content-Type', 'application/json')
        .header(
          'Content-Disposition',
          `attachment; filename="recurrsive-snapshot-${snapshot.exported_at.slice(0, 10)}.json"`,
        )
        .send(snapshot);
    } catch (err) {
      return sendInternalError(request, reply, err, 'Failed to export snapshot');
    }
  });

  /**
   * POST /api/v1/snapshots/import
   *
   * Import a previously exported snapshot into the knowledge graph.
   * Upserts all entities and relationships from the snapshot file, in one
   * transaction: a snapshot is imported whole or not at all. At most
   * 200,000 entities and 200,000 relationships (413 beyond).
   */
  app.post<{ Body: Partial<GraphSnapshot> }>('/api/v1/snapshots/import', {
    preHandler: [authMiddleware],
    bodyLimit: 50 * 1024 * 1024,
    schema: {
      body: {
        type: 'object', required: ['entities', 'relationships'],
        properties: {
          entities: { type: 'array', items: { type: 'object' } },
          relationships: { type: 'array', items: { type: 'object' } },
        },
      },
    },
  }, async (request, reply) => {
    const state = await projectState(request);
    if (!state.isInitialized()) {
      return sendNoAnalysis(reply);
    }

    try {
      // Checked whole (its lists, their size, every record against the graph's schema), then written in one transaction:
      // by a worker when the graph is a file, so the server keeps answering while it writes. The graph has one writer at
      // a time: refused while an analysis runs or waits, and none starts until the import is done
      const result = await projects.writeOutsideAnalysis(state.analysedPath, () => importSnapshot(state.graphLocation(), request.body));
      if (isSnapshotRefusal(result)) {
        return result.code === 'too_large'
          ? reply.status(413).send({ error: 'Payload Too Large', message: result.message, code: 'SNAPSHOT_TOO_LARGE' })
          : reply.status(400).send({ error: 'Bad request', message: result.message });
      }

      return reply.status(200).send({
        message: 'Snapshot imported successfully',
        data: {
          entities_imported: result.entities,
          relationships_imported: result.relationships,
          source_version: result.source_version,
          source_project: result.source_project,
          exported_at: result.exported_at,
        },
      });
    } catch (err) {
      if (err instanceof HttpError) return reply.status(err.statusCode).send({ error: 'Conflict', message: err.message, code: err.code });
      return sendInternalError(request, reply, err, 'Failed to import snapshot');
    }
  });

  /**
   * GET /api/v1/analysis/compare
   *
   * The latest successful run of the project against an earlier successful
   * one: how many findings and opportunities each had, and the difference.
   * Counts only: runs keep no list of what they found, so which opportunity
   * was fixed or came back is told by the outcomes, not here.
   *
   * Query params:
   * - baseline (optional): the ID of the run to compare against (default: the previous successful run)
   */
  app.get<{ Querystring: { baseline?: string } }>(
    '/api/v1/analysis/compare',
    { preHandler: [authMiddleware], schema: { querystring: { type: 'object', properties: { baseline: { type: 'string', minLength: 1, maxLength: 100 } } } } },
    async (request, reply) => {
      const state = await projectState(request);
      if (!state.isInitialized()) {
        return sendNoAnalysis(reply);
      }

      // Oldest first; a failed run found nothing, so it is neither side of a comparison
      const runs = state.getAnalysisHistory().filter((r) => r.status === 'success');
      const current = runs.at(-1);
      if (!current) {
        return sendNoAnalysis(reply);
      }
      const counts = (r: typeof current) => ({ run_id: r.id, finding_count: r.findingCount, opportunity_count: r.opportunityCount, analyzed_at: r.startedAt });

      const baseline = request.query.baseline ? runs.find((r) => r.id === request.query.baseline) : runs.at(-2);
      if (request.query.baseline && (!baseline || baseline.id === current.id)) {
        return reply.status(400).send({
          error: 'Bad request',
          message: baseline ? 'The baseline is the latest run itself: choose an earlier one.' : 'No successful run of this project has that ID.',
        });
      }
      if (!baseline) {
        return reply.status(200).send({
          data: {
            comparison: null,
            is_first_run: true,
            current: counts(current),
          },
        });
      }

      const signed = (n: number) => (n > 0 ? `+${n}` : String(n));
      const comparison: ComparisonResult = {
        finding_delta: current.findingCount - baseline.findingCount,
        opportunity_delta: current.opportunityCount - baseline.opportunityCount,
        summary: '',
      };
      comparison.summary =
        `Findings ${baseline.findingCount} → ${current.findingCount} (${signed(comparison.finding_delta)}), ` +
        `opportunities ${baseline.opportunityCount} → ${current.opportunityCount} (${signed(comparison.opportunity_delta)}).`;

      return reply.status(200).send({
        data: { comparison, is_first_run: false, current: counts(current), baseline: counts(baseline) },
      });
    },
  );
}
