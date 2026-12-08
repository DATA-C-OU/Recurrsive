/**
 * @module @recurrsive/server/routes/export
 *
 * Data export routes for generating downloadable analysis data
 * in JSON, CSV, and Markdown formats.
 *
 * @packageDocumentation
 */

import type { FastifyInstance } from 'fastify';
import { sendNoAnalysis } from './errors.js';
import { createLogger, generateId, nowISO } from '@recurrsive/core';
import type { EntityType } from '@recurrsive/core';
import { projectState } from '../project-states.js';
import type { ServerState } from '../state.js';
import { generateReport } from '@recurrsive/presentation';
import { coverageReport } from '@recurrsive/engine';
import { store } from '../store.js';
import { authMiddleware } from '../middleware/auth.js';

const logger = createLogger({ context: { component: 'server:routes:export' } });

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

type ExportFormat = 'json' | 'csv' | 'markdown' | 'sarif';
type ExportScope = 'findings' | 'opportunities' | 'health' | 'all';

interface ExportRequest {
  format: ExportFormat;
  scope: ExportScope;
  filters?: {
    severity?: string;
    category?: string;
    status?: string;
  };
}

interface ExportRecord {
  export_id: string;
  format: ExportFormat;
  scope: ExportScope;
  status: string;
  download_url: string;
  record_count: number;
  generated_at: string;
  filters?: Record<string, string>;
  /** The project exported (exports made before projects were recorded have none). */
  project?: { id: string | null; name: string };
}

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

const VALID_FORMATS: ExportFormat[] = ['json', 'csv', 'markdown', 'sarif'];
const VALID_SCOPES: ExportScope[] = ['findings', 'opportunities', 'health', 'all'];

// ---------------------------------------------------------------------------
// Content: rendered once, when the export is created, from the project's
// latest analysis with the request's filters applied.
// ---------------------------------------------------------------------------

type Filters = NonNullable<ExportRequest['filters']>;

/** One CSV cell (RFC 4180): quoted when it holds a comma, quote or line break. */
function csvCell(value: string | number | null | undefined): string {
  let text = value === null || value === undefined ? '' : String(value);
  // Names come from the analysed repository: text a spreadsheet would run as a formula is kept as text
  if (typeof value === 'string' && /^[=+\-@\t\r]/.test(text)) text = `'${text}`;
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

function csv(rows: Array<Array<string | number | null | undefined>>): string {
  return rows.map((r) => r.map(csvCell).join(',')).join('\r\n') + '\r\n';
}

function mdCell(value: string | number | null | undefined): string {
  return String(value ?? '').replace(/\|/g, '\\|').replace(/\r?\n/g, ' ');
}

function firstLocation(locations: ReadonlyArray<{ file: string; start_line?: number }>): string {
  const l = locations[0];
  return l ? `${l.file}${l.start_line ? `:${l.start_line}` : ''}` : '';
}

/** What an export of this project contains, or null before any analysis. */
function exportData(state: ServerState, filters: Filters = {}) {
  const cache = state.isInitialized() ? state.getAnalysisCache() : null;
  if (!cache) return null;
  const findings = cache.findings.filter((f) =>
    (!filters.severity || f.severity === filters.severity) && (!filters.category || f.category === filters.category));
  const opportunities = cache.opportunities.filter((o) =>
    (!filters.severity || o.severity === filters.severity) && (!filters.category || o.category === filters.category)
    && (!filters.status || o.status === filters.status));
  const health = state.getHealthScore();
  return {
    project: state.getProjectInfo().name,
    analyzedAt: cache.analyzedAt,
    findings,
    opportunities,
    health: health ? { overall: health.overall, dimensions: health.dimensions.map((d) => ({ dimension: d.dimension, score: d.score })), coverage: coverageReport(health.coverage) } : null,
  };
}

function recordCount(data: NonNullable<ReturnType<typeof exportData>>, format: ExportFormat, scope: ExportScope): number {
  // SARIF holds the opportunities (one result per location), whatever else was analysed
  if (format === 'sarif') return data.opportunities.length;
  const health = data.health ? 1 : 0;
  return scope === 'findings' ? data.findings.length
    : scope === 'opportunities' ? data.opportunities.length
      : scope === 'health' ? health
        : data.findings.length + data.opportunities.length + health;
}

/** A dimension none of whose rules ran: said, never scored. */
const NOT_MEASURED = 'not measured';

function renderExport(data: NonNullable<ReturnType<typeof exportData>>, format: ExportFormat, scope: ExportScope): string {
  const wants = (s: Exclude<ExportScope, 'all'>) => scope === 'all' || scope === s;
  if (format === 'sarif') {
    // The one SARIF writer (validated against the OASIS 2.1.0 schema): results per opportunity location
    return generateReport(data.opportunities, 'sarif', { title: `Recurrsive: ${data.project}` });
  }
  if (format === 'json') {
    return JSON.stringify({
      project: data.project,
      analyzed_at: data.analyzedAt,
      ...(wants('findings') ? { findings: data.findings } : {}),
      ...(wants('opportunities') ? { opportunities: data.opportunities } : {}),
      ...(wants('health') ? { health: data.health } : {}),
    }, null, 2);
  }
  if (format === 'csv') {
    const parts: string[] = [];
    if (wants('findings')) {
      parts.push(csv([['id', 'title', 'severity', 'category', 'rule', 'confidence', 'location', 'occurrences'],
        ...data.findings.map((f) => [f.id, f.title, f.severity, f.category, f.tags[0] ?? '', f.confidence, firstLocation(f.locations), f.locations.length])]));
    }
    if (wants('opportunities')) {
      parts.push(csv([['id', 'title', 'severity', 'category', 'status', 'rule', 'confidence', 'occurrences', 'effort_hours'],
        ...data.opportunities.map((o) => [o.id, o.title, o.severity, o.category, o.status, o.tags?.[0] ?? '', o.confidence, o.locations.length, o.effort?.estimated_hours ?? ''])]));
    }
    if (wants('health') && data.health) {
      parts.push(csv([['dimension', 'score'], ['overall', data.health.overall], ...data.health.dimensions.map((d) => [d.dimension, d.score ?? NOT_MEASURED])]));
    }
    return parts.join('\r\n');
  }
  const lines = [`# ${mdCell(data.project)}: ${scope === 'all' ? 'findings, opportunities and health' : scope}`, '', `Analysis of ${data.analyzedAt}.`, ''];
  if (wants('findings')) {
    lines.push('## Findings', '', '| Severity | Title | Category | Location |', '|---|---|---|---|',
      ...data.findings.map((f) => `| ${f.severity} | ${mdCell(f.title)} | ${f.category} | ${mdCell(firstLocation(f.locations))} |`), '');
  }
  if (wants('opportunities')) {
    lines.push('## Opportunities', '', '| Severity | Title | Status | Occurrences |', '|---|---|---|---|',
      ...data.opportunities.map((o) => `| ${o.severity} | ${mdCell(o.title)} | ${o.status} | ${o.locations.length} |`), '');
  }
  if (wants('health') && data.health) {
    lines.push('## Health', '', `Overall: ${data.health.overall}`, '', data.health.coverage.summary, '', '| Dimension | Score |', '|---|---|',
      ...data.health.dimensions.map((d) => `| ${d.dimension} | ${d.score ?? NOT_MEASURED} |`), '');
  }
  return lines.join('\n');
}

/** Exports kept (oldest trimmed with their content). */
const MAX_EXPORTS = 500;

async function saveExport(record: ExportRecord, content: string): Promise<void> {
  await store.set<ExportRecord>('exports', record.export_id, record);
  await store.set('export_files', record.export_id, { content });
  await store.trim('exports', MAX_EXPORTS);
  await store.trim('export_files', MAX_EXPORTS);
}

// ---------------------------------------------------------------------------
// Route registration
// ---------------------------------------------------------------------------

/**
 * Register export routes.
 *
 * @param app - Fastify instance.
 */
export async function registerExportRoutes(app: FastifyInstance): Promise<void> {
  /**
   * POST /api/v1/export
   *
   * Create a new data export.
   */
  app.post<{ Body: ExportRequest }>(
    '/api/v1/export',
    {
      schema: {
        body: {
          type: 'object', required: ['format', 'scope'], additionalProperties: false,
          properties: {
            format: { type: 'string', enum: [...VALID_FORMATS] },
            scope: { type: 'string', enum: [...VALID_SCOPES] },
            filters: {
              type: 'object', additionalProperties: false,
              properties: { severity: { type: 'string', maxLength: 32 }, category: { type: 'string', maxLength: 64 }, status: { type: 'string', maxLength: 32 } },
            },
          },
        },
      },
    },
    async (request, reply) => {
      const state = await projectState(request);
      const { format, scope, filters } = request.body ?? ({} as ExportRequest);

      if (!format || !VALID_FORMATS.includes(format)) {
        return reply.status(400).send({
          error: 'Invalid format',
          message: `Format must be one of: ${VALID_FORMATS.join(', ')}`,
          valid_formats: VALID_FORMATS,
        });
      }

      if (!scope || !VALID_SCOPES.includes(scope)) {
        return reply.status(400).send({
          error: 'Invalid scope',
          message: `Scope must be one of: ${VALID_SCOPES.join(', ')}`,
          valid_scopes: VALID_SCOPES,
        });
      }

      if (format === 'sarif' && scope !== 'opportunities' && scope !== 'all') {
        return reply.status(400).send({
          error: 'Invalid scope',
          message: 'SARIF holds opportunities (one result per location). Use scope "opportunities", or another format for findings or health.',
        });
      }

      const data = exportData(state, filters ?? {});
      if (!data) return sendNoAnalysis(reply);
      const exportId = `exp_${generateId().slice(0, 8)}`;
      const record: ExportRecord = {
        export_id: exportId,
        format,
        // What the file holds: a SARIF export is the opportunities
        scope: format === 'sarif' ? 'opportunities' : scope,
        status: 'completed',
        download_url: `/api/v1/export/${exportId}/download`,
        record_count: recordCount(data, format, scope),
        generated_at: nowISO(),
        ...(filters && Object.keys(filters).length > 0 ? { filters: filters as Record<string, string> } : {}),
        project: { id: state.getProjectId(), name: data.project },
      };
      await saveExport(record, renderExport(data, format, scope));
      logger.info(`Export created: ${exportId} (${format}/${scope})`);

      return reply.status(201).send({ data: record });
    },
  );

  /**
   * GET /api/v1/export/:id/download
   *
   * Download a previously generated export.
   */
  app.get<{ Params: { id: string } }>(
    '/api/v1/export/:id/download',
    async (request, reply) => {
      const { id } = request.params;
      const record = await store.get<ExportRecord>('exports', id);

      if (!record) {
        return reply.status(404).send({
          error: 'Export not found',
          message: `No export with ID "${id}" found`,
        });
      }

      const file = await store.get<{ content: string }>('export_files', id);
      if (!file) {
        return reply.status(410).send({ error: 'Gone', message: 'This export was made before exports kept their content; create it again.' });
      }
      const content = file.content;

      const contentTypes: Record<ExportFormat, string> = {
        json: 'application/json; charset=utf-8',
        csv: 'text/csv; charset=utf-8',
        markdown: 'text/markdown; charset=utf-8',
        sarif: 'application/sarif+json; charset=utf-8',
      };

      return reply
        .header('Content-Type', contentTypes[record.format])
        .header(
          'Content-Disposition',
          `attachment; filename="recurrsive-export-${id}.${record.format === 'markdown' ? 'md' : record.format}"`,
        )
        .send(content);
    },
  );

  /**
   * GET /api/v1/export/history
   *
   * List all past exports.
   */
  app.get('/api/v1/export/history', async (_request, reply) => {
    const all = await store.all<ExportRecord>('exports');
    return reply.send({
      data: all,
      total: all.length,
    });
  });

  /**
   * GET /api/v1/export/findings/:format
   *
   * Direct download of findings in the specified format. Supported
   * formats: `json`, `csv`, `markdown`. The dashboard's report page
   * uses these for one-click download buttons.
   */
  app.get<{ Params: { format: string } }>(
    '/api/v1/export/findings/:format',
    { preHandler: [authMiddleware] },
    async (request, reply) => {
      const { format } = request.params;

      if (!VALID_FORMATS.includes(format as ExportFormat)) {
        return reply.status(400).send({
          error: 'Invalid format',
          message: `Format must be one of: ${VALID_FORMATS.join(', ')}`,
          valid_formats: VALID_FORMATS,
        });
      }

      const data = exportData(await projectState(request));
      if (!data) return sendNoAnalysis(reply);
      const content = renderExport(data, format as ExportFormat, 'findings');
      const ext = format === 'markdown' ? 'md' : format;

      const contentTypes: Record<string, string> = {
        json: 'application/json; charset=utf-8',
        csv: 'text/csv; charset=utf-8',
        markdown: 'text/markdown; charset=utf-8',
        sarif: 'application/sarif+json; charset=utf-8',
      };

      return reply
        .header('Content-Type', contentTypes[format] ?? 'application/octet-stream')
        .header(
          'Content-Disposition',
          `attachment; filename="recurrsive-findings.${ext}"`,
        )
        .send(content);
    },
  );

  /**
   * GET /api/v1/export/graph/:format
   *
   * Direct download of graph data in the specified format. Supported
   * formats: `json`, `csv`, `graphml`. The dashboard's report page
   * uses these for one-click download buttons.
   */
  app.get<{ Params: { format: string } }>(
    '/api/v1/export/graph/:format',
    { preHandler: [authMiddleware] },
    async (request, reply) => {
      const state = await projectState(request);
      const { format } = request.params;
      const validGraphFormats = ['json', 'csv', 'graphml'];

      if (!validGraphFormats.includes(format)) {
        return reply.status(400).send({
          error: 'Invalid format',
          message: `Format must be one of: ${validGraphFormats.join(', ')}`,
          valid_formats: validGraphFormats,
        });
      }

      if (!state.isInitialized()) {
        return sendNoAnalysis(reply);
      }

      try {
        const graph = state.getGraph();
        const stats = await graph.getStats();

        // Gather all entities
        const allEntities: Array<{ id: string; name: string; type: string; qualified_name: string }> = [];
        for (const entityType of Object.keys(stats.entityCountsByType)) {
          try {
            const entities = await graph.getEntities(entityType as EntityType);
            allEntities.push(...entities.map((e) => ({
              id: e.id,
              name: e.name,
              type: e.type,
              qualified_name: e.qualified_name,
            })));
          } catch {
            // Skip inaccessible entity types
          }
        }

        // Gather all relationships using direct SQL listing if available
        let allRels: Array<{ id: string; source_id: string; target_id: string; type: string }> = [];
        if ('listRelationships' in graph && typeof graph.listRelationships === 'function') {
          const result = await graph.listRelationships({ limit: 10000 });
          allRels = result.data.map((rel: { id: string; source_id: string; target_id: string; type: string }) => ({
            id: rel.id,
            source_id: rel.source_id,
            target_id: rel.target_id,
            type: rel.type,
          }));
        } else {
          // Fallback for non-AGE providers
          const seenIds = new Set<string>();
          for (const entity of allEntities) {
            try {
              const rels = await graph.getRelationships(entity.id);
              for (const rel of rels) {
                if (!seenIds.has(rel.id)) {
                  seenIds.add(rel.id);
                  allRels.push({
                    id: rel.id,
                    source_id: rel.source_id,
                    target_id: rel.target_id,
                    type: rel.type,
                  });
                }
              }
            } catch {
              // Skip errors
            }
          }
        }

        let content: string;
        let contentType: string;
        let ext: string;

        switch (format) {
          case 'json':
            content = JSON.stringify({ entities: allEntities, relationships: allRels }, null, 2);
            contentType = 'application/json; charset=utf-8';
            ext = 'json';
            break;

          case 'csv': {
            // Two tables in one file, each under its own header
            content = csv([
              ['kind', 'id', 'name', 'type', 'qualified_name'],
              ...allEntities.map((e) => ['entity', e.id, e.name, e.type, e.qualified_name]),
            ]) + '\r\n' + csv([
              ['kind', 'id', 'source_id', 'target_id', 'type'],
              ...allRels.map((r) => ['relationship', r.id, r.source_id, r.target_id, r.type]),
            ]);
            contentType = 'text/csv; charset=utf-8';
            ext = 'csv';
            break;
          }

          case 'graphml': {
            const xmlEntities = allEntities.map(
              (e) =>
                `    <node id="${e.id}">\n      <data key="name">${escapeXml(e.name)}</data>\n      <data key="type">${escapeXml(e.type)}</data>\n    </node>`,
            );
            const xmlEdges = allRels.map(
              (r) =>
                `    <edge id="${r.id}" source="${r.source_id}" target="${r.target_id}">\n      <data key="type">${escapeXml(r.type)}</data>\n    </edge>`,
            );
            content = [
              '<?xml version="1.0" encoding="UTF-8"?>',
              '<graphml xmlns="http://graphml.graphdrawing.org/xmlns">',
              '  <key id="name" for="node" attr.name="name" attr.type="string"/>',
              '  <key id="type" for="all" attr.name="type" attr.type="string"/>',
              '  <graph id="G" edgedefault="directed">',
              ...xmlEntities,
              ...xmlEdges,
              '  </graph>',
              '</graphml>',
            ].join('\n');
            contentType = 'application/xml; charset=utf-8';
            ext = 'graphml';
            break;
          }

          default:
            content = '{}';
            contentType = 'application/octet-stream';
            ext = 'bin';
        }

        return reply
          .header('Content-Type', contentType)
          .header(
            'Content-Disposition',
            `attachment; filename="recurrsive-graph.${ext}"`,
          )
          .send(content);
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        logger.error('Failed to export graph data', { error: message });
        return reply.status(500).send({
          error: 'Graph export failed',
          message,
        });
      }
    },
  );

  /**
   * GET /api/v1/export/report
   *
   * Generate a comprehensive report and return metadata with download URL.
   * Accepts optional `format` query param (json, csv, markdown; default: markdown).
   */
  app.get<{ Querystring: { format?: string } }>(
    '/api/v1/export/report',
    async (request, reply) => {
      const state = await projectState(request);
      const format = (request.query.format ?? 'markdown') as ExportFormat;

      if (!VALID_FORMATS.includes(format)) {
        return reply.status(400).send({
          error: 'Invalid format',
          message: `Format must be one of: ${VALID_FORMATS.join(', ')}`,
          valid_formats: VALID_FORMATS,
        });
      }

      const data = exportData(state);
      if (!data) return sendNoAnalysis(reply);
      const exportId = `rpt_${generateId().slice(0, 8)}`;
      const generatedAt = nowISO();
      const record: ExportRecord = {
        export_id: exportId,
        format,
        scope: format === 'sarif' ? 'opportunities' : 'all',
        status: 'completed',
        download_url: `/api/v1/export/${exportId}/download`,
        record_count: recordCount(data, format, 'all'),
        generated_at: generatedAt,
        project: { id: state.getProjectId(), name: data.project },
      };
      await saveExport(record, renderExport(data, format, 'all'));
      logger.info(`Report generated: ${exportId} (${format})`);

      return reply.status(200).send({
        data: {
          report_url: record.download_url,
          format,
          generated_at: generatedAt,
        },
      });
    },
  );
}

/** Escape special XML characters in a string. */
function escapeXml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}
