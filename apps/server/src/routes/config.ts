/**
 * @module @recurrsive/server/routes/config
 *
 * Effective server configuration. Every value returned is the one the
 * server actually uses; the only writable settings are those that change
 * behavior:
 *
 * - GET   /api/v1/config  — effective configuration (viewer)
 * - PATCH /api/v1/config  — analysis defaults (admin):
 *     `enabled_analyzers` (analyzers run when a request names none) and
 *     `enable_reasoning`  (LLM explanations when a request does not say) and
 *     `lookup_vulnerabilities` (ask osv.dev about what every project's
 *     lockfiles install) and
 *     `keep_code` (keep the lines of code results point at; off deletes
 *     those kept).
 *
 * Rule-level enable/disable lives at `PUT /api/v1/rules/:id`; deployment
 * settings (session lifetime, rate limit, LLM provider) are environment
 * variables and are reported read-only.
 */

import type { FastifyInstance } from 'fastify';
import { ANALYZER_DEFINITIONS } from '@recurrsive/analyzers';
import { VERSION } from '@recurrsive/core';
import { store } from '../store.js';
import { sessionMaxAgeMs } from '../middleware/sessions.js';
import { effectiveRateLimit } from '../middleware/rate-limit.js';
import { getRuleConfig } from './rules.js';
import { setupTokenRequired } from './setup.js';
import { forgetKeptCode } from '../kept-code.js';
import { getAnalysisSettings, saveAnalysisSettings, type AnalysisSettings } from '../analysis-settings.js';
import { LOOK_EVERY_MINUTES } from '../staying-current.js';

const ANALYZER_IDS = ANALYZER_DEFINITIONS.map((a) => a.id);

export async function registerConfigRoutes(app: FastifyInstance): Promise<void> {
  app.get('/api/v1/config', async (_request, reply) => {
    const settings = await getAnalysisSettings();
    const disabledRules = new Set((await getRuleConfig()).disabled);
    const enabled = new Set(settings.enabled_analyzers ?? ANALYZER_IDS);
    const ssoProviders = (await store.list<{ enabled?: boolean }>('sso_configs', { limit: 1000 })).data.filter((c) => c.enabled !== false).length;
    const rate = effectiveRateLimit();

    return reply.send({
      data: {
        version: VERSION,
        graph: { provider: 'sqlite' },
        store: { backend: store.backend },
        analyzers: ANALYZER_DEFINITIONS.map((a) => ({
          id: a.id,
          name: a.name,
          enabled: enabled.has(a.id),
          rules: a.rules.length,
          rules_disabled: a.rules.filter((r) => disabledRules.has(r.id)).length,
        })),
        reasoning: {
          configured: Boolean(process.env['RECURRSIVE_LLM_API_KEY']),
          provider: process.env['RECURRSIVE_LLM_PROVIDER'] ?? 'anthropic',
          enabled_by_default: settings.enable_reasoning ?? false,
        },
        assistant: {
          // whether people may ask in words: on unless an admin turned it off, and answered only where a model is configured
          enabled: settings.assistant !== false,
        },
        vulnerabilities: {
          // which database is asked, and whether every analysis here asks it (a repository's own configuration can ask for itself)
          source: 'osv.dev',
          lookup_by_default: settings.lookup_vulnerabilities ?? false,
        },
        code: {
          // whether an analysis keeps the lines its results point at (a repository's own configuration can say no for itself)
          kept: settings.keep_code !== false,
        },
        current: {
          // whether the server looks at each repository and analyzes again what is out of date (a project can choose for itself), and how often it looks
          kept: settings.keep_current !== false,
          looks_every_minutes: LOOK_EVERY_MINUTES,
        },
        security: {
          session_max_age_minutes: Math.round(sessionMaxAgeMs() / 60_000),
          rate_limit: rate ? { max: rate.max, account_max: rate.userMax, window_seconds: Math.round(rate.windowMs / 1000) } : null,
          sso_providers: ssoProviders,
          setup_token_required: setupTokenRequired(),
        },
        updated_at: settings.updated_at ?? null,
      },
    });
  });

  app.patch<{ Body: { enabled_analyzers?: string[]; enable_reasoning?: boolean; lookup_vulnerabilities?: boolean; keep_code?: boolean; assistant?: boolean; keep_current?: boolean } }>('/api/v1/config', {
    schema: {
      body: {
        type: 'object',
        additionalProperties: false,
        minProperties: 1,
        properties: {
          enabled_analyzers: { type: 'array', items: { type: 'string', enum: ANALYZER_IDS }, uniqueItems: true, description: 'Those an analysis runs when its request names none' },
          enable_reasoning: { type: 'boolean', description: 'Whether the model configured reads every analysis' },
          lookup_vulnerabilities: { type: 'boolean', description: 'Whether osv.dev is asked about what the lockfiles install' },
          keep_code: { type: 'boolean', description: 'Whether the lines a result points at are kept with it' },
          assistant: { type: 'boolean', description: 'Whether people may ask in words, answered by the model configured' },
          keep_current: { type: 'boolean', description: 'Whether the server looks at each project\'s repository and analyzes again what is out of date' },
        },
      },
    },
  }, async (request, reply) => {
    const current = await getAnalysisSettings();
    const next: AnalysisSettings = { ...current, updated_at: new Date().toISOString() };
    if (request.body.enabled_analyzers !== undefined) {
      if (request.body.enabled_analyzers.length === 0) {
        return reply.status(400).send({ error: 'Bad Request', message: 'enabled_analyzers must name at least one analyzer' });
      }
      next.enabled_analyzers = [...request.body.enabled_analyzers].sort();
    }
    if (request.body.enable_reasoning !== undefined) next.enable_reasoning = request.body.enable_reasoning;
    if (request.body.lookup_vulnerabilities !== undefined) next.lookup_vulnerabilities = request.body.lookup_vulnerabilities;
    if (request.body.keep_code !== undefined) next.keep_code = request.body.keep_code;
    if (request.body.assistant !== undefined) next.assistant = request.body.assistant;
    if (request.body.keep_current !== undefined) next.keep_current = request.body.keep_current;
    await saveAnalysisSettings(next);
    // Off deletes what was kept too
    if (request.body.keep_code === false) await forgetKeptCode();
    return reply.send({ data: next });
  });
}
