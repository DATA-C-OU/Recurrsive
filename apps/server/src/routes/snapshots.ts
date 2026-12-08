/**
 * @module @recurrsive/server/routes/snapshots
 *
 * Snapshot export/import routes for persisting and restoring
 * knowledge graph state. Also provides comparison endpoints
 * for diffing analysis runs.
 *
 * @packageDocumentation
 */

import { readFileSync } from 'node:fs';
import type { FastifyInstance } from 'fastify';
import { sendNoAnalysis } from './errors.js';
import type { Entity, Relationship, EntityType } from '@recurrsive/core';
import { nowISO, createLogger, EntitySchema, RelationshipSchema } from '@recurrsive/core';
import { projectState } from '../project-states.js';
import { authMiddleware } from '../middleware/auth.js';

const PKG_VERSION = JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf-8')).version as string;

const logger = createLogger({ context: { component: 'server:routes:snapshots' } });

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

/** Snapshot file format. */
interface Snapshot {
  version: string;
  exported_at: string;
  project: string;
  entities: Entity[];
  relationships: Relationship[];
  stats: {
    entity_count: number;
    relationship_count: number;
    entity_types: Record<string, number>;
    relationship_types: Record<string, number>;
  };
}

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
      const graph = state.getGraph();
      const graphStats = await graph.getStats();

      // Fetch all entities by type
      const allEntities: Entity[] = [];
      for (const type of Object.keys(graphStats.entityCountsByType)) {
        const typed = await graph.getEntities(type as EntityType);
        allEntities.push(...typed);
      }

      // Fetch all relationships
      const allRelationships: Relationship[] = [];
      for (const entity of allEntities) {
        const rels = await graph.getRelationships(entity.id);
        for (const rel of rels) {
          // Avoid duplicates (relationships are returned for both source and target)
          if (!allRelationships.some((r) => r.id === rel.id)) {
            allRelationships.push(rel);
          }
        }
      }

      const snapshot: Snapshot = {
        version: PKG_VERSION,
        exported_at: nowISO(),
        project: state.getProjectPath() ?? 'unknown',
        entities: allEntities,
        relationships: allRelationships,
        stats: {
          entity_count: allEntities.length,
          relationship_count: allRelationships.length,
          entity_types: graphStats.entityCountsByType,
          relationship_types: graphStats.relationshipCountsByType,
        },
      };

      return reply
        .status(200)
        .header('Content-Type', 'application/json')
        .header(
          'Content-Disposition',
          `attachment; filename="recurrsive-snapshot-${new Date().toISOString().slice(0, 10)}.json"`,
        )
        .send(snapshot);
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      logger.error('Failed to export snapshot', { error: message });
      return reply.status(500).send({
        error: 'Export failed',
        message,
      });
    }
  });

  /**
   * POST /api/v1/snapshots/import
   *
   * Import a previously exported snapshot into the knowledge graph.
   * Upserts all entities and relationships from the snapshot file.
   */
  app.post<{ Body: Snapshot }>('/api/v1/snapshots/import', {
    preHandler: [authMiddleware],
    bodyLimit: 50 * 1024 * 1024,
    schema: {
      body: {
        type: 'object', required: ['entities', 'relationships'],
        properties: {
          entities: { type: 'array', maxItems: 500_000, items: { type: 'object' } },
          relationships: { type: 'array', maxItems: 2_000_000, items: { type: 'object' } },
        },
      },
    },
  }, async (request, reply) => {
    const state = await projectState(request);
    if (!state.isInitialized()) {
      return sendNoAnalysis(reply);
    }

    const body = request.body;

    // Validate snapshot structure
    if (!body || !Array.isArray(body.entities) || !Array.isArray(body.relationships)) {
      return reply.status(400).send({
        error: 'Bad request',
        message: 'Invalid snapshot format. Must contain "entities" and "relationships" arrays.',
      });
    }

    // Every record must match the graph schema before anything is written.
    const badEntity = body.entities.findIndex((e) => !EntitySchema.safeParse(e).success);
    const badRel = body.relationships.findIndex((r) => !RelationshipSchema.safeParse(r).success);
    if (badEntity >= 0 || badRel >= 0) {
      return reply.status(400).send({
        error: 'Bad request',
        message: badEntity >= 0 ? `entities[${badEntity}] does not match the entity schema` : `relationships[${badRel}] does not match the relationship schema`,
      });
    }

    try {
      const graph = state.getGraph();
      let entitiesImported = 0;
      let relationshipsImported = 0;

      // Upsert entities
      for (const entity of body.entities) {
        await graph.upsertEntity(entity);
        entitiesImported++;
      }

      // Upsert relationships
      for (const rel of body.relationships) {
        await graph.upsertRelationship(rel);
        relationshipsImported++;
      }

      return reply.status(200).send({
        message: 'Snapshot imported successfully',
        data: {
          entities_imported: entitiesImported,
          relationships_imported: relationshipsImported,
          source_version: body.version ?? 'unknown',
          source_project: body.project ?? 'unknown',
          exported_at: body.exported_at ?? 'unknown',
        },
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      logger.error('Failed to import snapshot', { error: message });
      return reply.status(500).send({
        error: 'Import failed',
        message,
      });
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
