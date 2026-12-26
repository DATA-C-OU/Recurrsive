/**
 * @module @recurrsive/server/routes/rules
 *
 * The rule catalog (what the analysis checks, how precise each rule is and
 * why), per-deployment rule configuration, and the outcome log produced by
 * re-analysis.
 *
 * - GET  /api/v1/rules           — catalog with enabled state and what each found here (viewer)
 * - GET  /api/v1/rules/:id       — one rule, with an example in each language it reads (viewer)
 * - PUT  /api/v1/rules/:id       — enable/disable a rule (admin)
 * - GET  /api/v1/outcomes        — verified outcomes, newest first (viewer)
 */

import { projectState } from '../project-states.js';
import type { FastifyInstance } from 'fastify';
import { ANALYZER_DEFINITIONS, examplesOf, isOptIn, languagesRead } from '@recurrsive/analyzers';
import { store } from '../store.js';
import { outcomeCounts } from '@recurrsive/opportunities';
import { outcomesOf } from '../run-history.js';
import { knownName, type RuleExample } from '@recurrsive/core';
import * as Q from './query.js';
import { foundHere, type FoundInProject } from '../standings.js';
import { getRuleConfig, RULE_CONFIG_ID as CONFIG_ID, RULE_CONFIG_TABLE as CONFIG_TABLE, type RuleConfig } from '../rule-config.js';

export { getRuleConfig, type RuleConfig };

function catalog(disabled: Set<string>, found: ReadonlyMap<string, readonly FoundInProject[]>) {
  return ANALYZER_DEFINITIONS.flatMap((a) => a.rules.map((r) => ({
    id: r.id,
    analyzer: a.id,
    analyzer_name: a.name,
    title: r.title,
    // what the rest of the world calls it; an entry of a public catalog (CWE, WCAG) with its address there
    known_as: r.knownAs.map(knownName),
    category: r.category,
    severity: r.severity,
    precision: r.precision,
    // where the precision comes from: the author's estimate, and what reviewers judged of the rule's findings when any were
    stated_precision: r.stated ?? r.precision,
    judged: r.judged ?? null,
    basis: r.basis,
    rationale: r.rationale,
    fix: r.fix,
    // what no analysis can see of the fix, and a person has to do or look at; null where nothing stays
    check_yourself: r.checkYourself ?? null,
    effort: r.effort,
    quantifiable_with: r.quantifiableWith ?? [],
    // the languages whose code it reads: no part of an analysis of a project with none of it; null for one that reads the repository itself
    languages: languagesRead(r) ?? null,
    // reads evidence gathered only when an analysis asks for it: no part of an analysis that did not
    when_asked: isOptIn(r),
    enabled: !disabled.has(r.id),
    // what it found in the projects analyzed here, and what was decided of it
    found: found.get(r.id) ?? [],
  })));
}

const noRule = (id: string): string => `No rule has the id "${id}"; GET /api/v1/rules lists them.`;

/** A rule in full: what the list says of it, and what it finds and advises, shown. */
type RuleInFull = ReturnType<typeof catalog>[number] & { examples: readonly RuleExample[] };

export async function registerRuleRoutes(app: FastifyInstance): Promise<void> {
  app.get('/api/v1/rules', async (_request, reply) => {
    const config = await getRuleConfig();
    const rules = catalog(new Set(config.disabled), await foundHere());
    return reply.send({ data: rules, total: rules.length });
  });

  app.get<{ Params: { id: string } }>('/api/v1/rules/:id', async (request, reply) => {
    const { id } = request.params;
    const config = await getRuleConfig();
    const rule = catalog(new Set(config.disabled), await foundHere()).find((r) => r.id === id);
    if (!rule) return reply.status(404).send({ error: 'Not Found', message: noRule(id) });
    const data: RuleInFull = { ...rule, examples: examplesOf(id) };
    return reply.send({ data });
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
      return reply.status(404).send({ error: 'Not Found', message: noRule(request.params.id) });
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
    // The selected project's outcomes, newest first
    const state = await projectState(request);
    if (!state.isInitialized()) return reply.send({ data: [], total: 0 });
    const all = await outcomesOf(state.getProjectPath());
    // Each with its counts in words, the one sentence every surface shows ("11 → 0 occurrences (10 fixed, 1 suppressed in the repository)").
    const outcomes = all.reverse().slice(0, request.query.limit).map((o) => ({ ...o, counts: outcomeCounts(o) }));
    return reply.send({ data: outcomes, total: all.length });
  });
}
