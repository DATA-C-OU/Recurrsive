/**
 * @module @recurrsive/server/routes/rules
 *
 * The rule catalogue (what the analysis checks, how precise each rule is and
 * why), per-deployment rule configuration, and the outcome log produced by
 * re-analysis.
 *
 * - GET  /api/v1/rules           — catalogue with enabled state (viewer)
 * - PUT  /api/v1/rules/:id       — enable/disable a rule (admin)
 * - GET  /api/v1/outcomes        — verified outcomes, newest first (viewer)
 */

import { projectState } from '../project-states.js';
import type { FastifyInstance } from 'fastify';
import { ANALYZER_DEFINITIONS, isOptIn } from '@recurrsive/analyzers';
import { store } from '../store.js';
import { outcomeCounts } from '@recurrsive/opportunities';
import type { StoredOutcome } from '../timeline.js';
import * as Q from './query.js';
import { getRuleConfig, RULE_CONFIG_ID as CONFIG_ID, RULE_CONFIG_TABLE as CONFIG_TABLE, type RuleConfig } from '../rule-config.js';

export { getRuleConfig, type RuleConfig };

function catalogue(disabled: Set<string>) {
  return ANALYZER_DEFINITIONS.flatMap((a) => a.rules.map((r) => ({
    id: r.id,
    analyzer: a.id,
    analyzer_name: a.name,
    title: r.title,
    category: r.category,
    severity: r.severity,
    precision: r.precision,
    // where the precision comes from: the author's estimate, and what reviewers judged of the rule's findings when any were
    stated_precision: r.stated ?? r.precision,
    judged: r.judged ?? null,
    basis: r.basis,
    rationale: r.rationale,
    fix: r.fix,
    effort: r.effort,
    quantifiable_with: r.quantifiableWith ?? [],
    // reads evidence gathered only when an analysis asks for it: no part of an analysis that did not
    when_asked: isOptIn(r),
    enabled: !disabled.has(r.id),
  })));
}

export async function registerRuleRoutes(app: FastifyInstance): Promise<void> {
  app.get('/api/v1/rules', async (_request, reply) => {
    const config = await getRuleConfig();
    const rules = catalogue(new Set(config.disabled));
    return reply.send({ data: rules, total: rules.length });
  });

  app.put<{ Params: { id: string }; Body: { enabled: boolean } }>('/api/v1/rules/:id', {
    schema: {
      body: {
        type: 'object',
        required: ['enabled'],
        additionalProperties: false,
        properties: { enabled: { type: 'boolean' } },
      },
    },
  }, async (request, reply) => {
    const known = new Set(ANALYZER_DEFINITIONS.flatMap((a) => a.rules.map((r) => r.id)));
    if (!known.has(request.params.id)) {
      return reply.status(404).send({ error: 'Not Found', message: `Unknown rule ${request.params.id}` });
    }
    const config = await getRuleConfig();
    const disabled = new Set(config.disabled);
    if (request.body.enabled) disabled.delete(request.params.id);
    else disabled.add(request.params.id);
    const next: RuleConfig = { disabled: [...disabled].sort(), updatedAt: new Date().toISOString() };
    await store.set(CONFIG_TABLE, CONFIG_ID, next);
    return reply.send({ data: { id: request.params.id, enabled: request.body.enabled, disabled: next.disabled } });
  });

  app.get<{ Querystring: { limit: number } }>('/api/v1/outcomes', {
    schema: { querystring: Q.queryOf({ limit: Q.page(100, 1000).limit }) },
  }, async (request, reply) => {
    // The selected project's outcomes, newest first (the ledger holds every project's)
    const state = await projectState(request);
    if (!state.isInitialized()) return reply.send({ data: [], total: 0 });
    const where = state.getProjectPath();
    const all = (await store.all<StoredOutcome>('outcomes')).filter((o) => o.project === where);
    // Each with its counts in words, the one sentence every surface shows ("11 → 0 occurrences (10 fixed, 1 suppressed in the repository)").
    // `project` is where the server keeps the checkout: the key the ledger is filtered by, not something to tell a client
    const outcomes = all.reverse().slice(0, request.query.limit).map(({ project: _where, ...o }) => ({ ...o, counts: outcomeCounts(o) }));
    return reply.send({ data: outcomes, total: all.length });
  });
}
