/**
 * @module @recurrsive/server/routes/policies
 *
 * Policy evaluation and governance routes.
 *
 * Provides endpoints for listing active policies, evaluating
 * opportunities against policies, and checking policy compliance.
 *
 * @packageDocumentation
 */

import type { FastifyInstance } from 'fastify';
import { createLogger } from '@recurrsive/core';
import { sendNoAnalysis } from './errors.js';
import { projectState } from '../project-states.js';
import { PolicyEngine, BUILTIN_POLICIES } from '@recurrsive/policy';
import { CLOSED_STATUSES } from '@recurrsive/opportunities';
import { authMiddleware } from '../middleware/auth.js';

const logger = createLogger({ context: { component: 'server:routes:policies' } });

// ---------------------------------------------------------------------------
// Route registration
// ---------------------------------------------------------------------------

/**
 * Register policy enforcement routes.
 *
 * @param app - Fastify instance.
 */
export async function registerPolicyRoutes(app: FastifyInstance): Promise<void> {
  // Lazily-initialized policy engine with built-in policies
  let engine: PolicyEngine | null = null;

  function getEngine(): PolicyEngine {
    if (!engine) {
      engine = new PolicyEngine(BUILTIN_POLICIES);
    }
    return engine;
  }

  /**
   * GET /api/v1/policies
   *
   * List all active policy sets and their rules.
   */
  app.get('/api/v1/policies', { preHandler: [authMiddleware] }, async (request, reply) => {
    try {
      const pe = getEngine();
      const policySets = pe.getPolicies();

      return reply.status(200).send({
        data: policySets.map((ps) => ({
          id: ps.id,
          name: ps.name,
          description: ps.description,
          enabled: ps.enabled,
          rule_count: ps.rules.length,
          rules: ps.rules.map((r) => ({
            id: r.id,
            name: r.name,
            description: r.description,
            scope: r.scope,
            action: r.action,
            condition: r.condition,
          })),
        })),
        total: policySets.length,
        builtin_count: BUILTIN_POLICIES.length,
      });
    } catch (err) {
      logger.error('Operation failed.', { url: request.url, error: err instanceof Error ? err.message : String(err) });
      return reply.status(500).send({ error: 'Internal server error', message: 'Operation failed.' });
    }
  });

  /**
   * GET /api/v1/policies/:id
   *
   * Return a single policy set by its ID with full rule details.
   */
  app.get<{ Params: { id: string } }>('/api/v1/policies/:id', { preHandler: [authMiddleware] }, async (request, reply) => {
    try {
      const pe = getEngine();
      const ps = pe.getPolicySet(request.params.id);

      if (!ps) {
        return reply.status(404).send({
          error: 'Not found',
          message: `Policy set '${request.params.id}' not found.`,
        });
      }

      return reply.status(200).send({
        data: {
          id: ps.id,
          name: ps.name,
          description: ps.description,
          enabled: ps.enabled,
          rule_count: ps.rules.length,
          rules: ps.rules.map((r) => ({
            id: r.id,
            name: r.name,
            description: r.description,
            scope: r.scope,
            action: r.action,
            condition: r.condition,
            message: r.message,
            metadata: r.metadata,
          })),
        },
      });
    } catch (err) {
      logger.error('Operation failed.', { url: request.url, error: err instanceof Error ? err.message : String(err) });
      return reply.status(500).send({ error: 'Internal server error', message: 'Operation failed.' });
    }
  });

  /**
   * POST /api/v1/policies/evaluate
   *
   * Evaluate all opportunities against active policies and return
   * a compliance report.
   *
   * Request body (optional):
   * - opportunity_ids: string[] — Evaluate only these opportunities
   *   (defaults to all)
   */
  app.post<{ Body: { opportunity_ids?: string[] } }>(
    '/api/v1/policies/evaluate',
    {
      preHandler: [authMiddleware],
      schema: {
        body: {
          anyOf: [
            { type: 'null' },
            {
              type: 'object', additionalProperties: false,
              properties: { opportunity_ids: { type: 'array', maxItems: 10_000, items: { type: 'string', maxLength: 128 } } },
            },
          ],
        },
      },
    },
    async (request, reply) => {
      const state = await projectState(request);
      if (!state.isInitialized()) {
        return sendNoAnalysis(reply);
      }

      try {
        const pe = getEngine();
        const manager = state.getOpportunities();
        const allOpportunities = manager.list();

        // The ones asked for; otherwise the open ones (a fixed or rejected opportunity is nobody's to approve or block)
        const ids = request.body?.opportunity_ids;
        const opportunities = ids
          ? allOpportunities.filter((o) => ids.includes(o.id))
          : allOpportunities.filter((o) => !CLOSED_STATUSES.has(o.status));

        const results = opportunities.map((opp) => {
          const result = pe.passes(opp);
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

        return reply.status(200).send({
          data: {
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
          },
        });
      } catch (err) {
        logger.error('Operation failed.', { url: request.url, error: err instanceof Error ? err.message : String(err) });
        return reply.status(500).send({ error: 'Internal server error', message: 'Operation failed.' });
      }
    },
  );

  /**
   * GET /api/v1/policies/compliance
   *
   * Quick compliance check — returns the overall compliance rate
   * without full evaluation details.
   */
  app.get('/api/v1/policies/compliance', { preHandler: [authMiddleware] }, async (request, reply) => {
    const state = await projectState(request);
    if (!state.isInitialized()) {
      return sendNoAnalysis(reply);
    }

    try {
      const pe = getEngine();
      // Open opportunities: a fixed or rejected one is nobody's to approve or block
      const open = state.getOpportunities().list().filter((o) => !CLOSED_STATUSES.has(o.status));

      let passed = 0;
      let blocked = 0;
      let needsApproval = 0;
      let warned = 0;
      const total = open.length;

      for (const opp of open) {
        const result = pe.passes(opp);
        if (result.passed) passed++;
        if (result.effectiveAction === 'block') blocked++;
        else if (result.effectiveAction === 'require_approval') needsApproval++;
        else if (result.effectiveAction === 'warn') warned++;
      }

      return reply.status(200).send({
        data: {
          total_opportunities: total,
          compliant: passed,
          blocked,
          needs_approval: needsApproval,
          warned,
          compliance_rate: total > 0 ? Math.round((passed / total) * 100) : 100,
          policy_sets_active: pe.getPolicies().filter((ps) => ps.enabled).length,
        },
      });
    } catch (err) {
      logger.error('Operation failed.', { url: request.url, error: err instanceof Error ? err.message : String(err) });
      return reply.status(500).send({ error: 'Internal server error', message: 'Operation failed.' });
    }
  });
}
