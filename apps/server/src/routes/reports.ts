/**
 * @module @recurrsive/server/routes/reports
 *
 * `GET /api/v1/reports/:format`: the report of a project's latest analysis
 * (`markdown`, `html`, `json` or `sarif`), the one report every surface
 * renders (`@recurrsive/presentation`).
 *
 * @packageDocumentation
 */

import type { FastifyInstance } from 'fastify';
import { sendNoAnalysis } from './errors.js';
import { projectState } from '../project-states.js';
import { createLogger } from '@recurrsive/core';
import { generateReport, REPORT_FILE_TYPES, REPORT_FORMATS, type ReportFormat } from '@recurrsive/presentation';
import { authMiddleware } from '../middleware/auth.js';
import { reportInputOf } from '../report.js';

const logger = createLogger({ context: { component: 'server:routes:reports' } });

function formatOf(value: string): ReportFormat | null {
  const v = value.toLowerCase() === 'md' ? 'markdown' : value.toLowerCase();
  return REPORT_FORMATS.find((f) => f === v) ?? null;
}

export async function registerReportRoutes(app: FastifyInstance): Promise<void> {
  app.get<{ Params: { format: string } }>(
    '/api/v1/reports/:format',
    { preHandler: [authMiddleware] },
    async (request, reply) => {
      const format = formatOf(request.params.format);
      if (!format) {
        return reply.status(400).send({
          error: 'Unsupported report format',
          message: `Format "${request.params.format}" is not supported. Use: ${REPORT_FORMATS.join(', ')}`,
          supported_formats: [...REPORT_FORMATS],
        });
      }
      const state = await projectState(request);
      const input = await reportInputOf(state);
      if (!input) return sendNoAnalysis(reply);

      try {
        const report = generateReport(input, format);
        const file = REPORT_FILE_TYPES[format];
        // A file name from the project's name: runs of other characters become one hyphen, none at either end
        const name = `recurrsive-${input.project.name.replace(/[^A-Za-z0-9._-]+/g, '-').replace(/^-+|-+$/g, '') || 'report'}.${file.extension}`;
        return reply
          .header('Content-Type', file.contentType)
          .header('Content-Disposition', `attachment; filename="${name}"`)
          .send(report);
      } catch (err) {
        logger.error('Failed to generate report', { error: err instanceof Error ? err.message : String(err), format });
        return reply.status(500).send({ error: 'Internal server error', message: 'Operation failed.' });
      }
    },
  );
}
