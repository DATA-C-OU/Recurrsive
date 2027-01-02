/**
 * Fixtures shaped like real `GET /api/v1/opportunities` responses
 * (captured from the server's analysis of packages/core).
 */

import type { Mock } from 'vitest';
import type { Opportunity } from '../lib/api';

/** `fetch` as the setup replaces it: every request a page or a handler makes passes through it. */
export const fetchMock = global.fetch as Mock;

export function makeOpportunity(overrides: Partial<Opportunity> = {}): Opportunity {
  return {
    id: '24c341ce-63fc-58b5-927c-8705a7de5b9f',
    title: 'Dependencies without a lockfile',
    type: 'risk',
    category: 'security',
    severity: 'medium',
    problem: 'package.json has dependencies and no lockfile.',
    evidence: [
      {
        id: '09ec20d2-fdb6-5bf6-b6fb-b40b090db57b',
        type: 'code',
        source: 'rule:dependency.missing-lockfile',
        description: 'package.json:1',
        data: { file: 'package.json', line: 1, column: 1 },
        entity_ids: [],
        collected_at: '2026-11-27T20:25:41.673Z',
        confidence: 0.95,
      },
    ],
    recommendation: 'Commit the lockfile your package manager produces and install with the frozen/ci mode in CI and Docker.',
    expected_impact: {
      summary: 'Without a lockfile every install resolves versions anew.',
      quantification: { status: 'not_quantified', missing_data: ['Dependency latency and error rates from APM or traces'] },
      metrics: [],
      affected_services: ['package.json'],
    },
    confidence: 0.95,
    effort: { t_shirt: 'xs', estimated_hours: 0.6, skills_required: ['application security'], dependencies: [] },
    risk: { level: 'medium', description: 'Builds are not reproducible.', mitigations: ['Fix behind tests.'] },
    validation: {
      steps: [
        { description: 'Re-run the analysis; rule dependency.missing-lockfile reports 0 occurrences (currently 1).', type: 'automated_test' },
        { description: 'Review the change against the rule rationale.', type: 'review' },
      ],
      success_criteria: ['dependency.missing-lockfile: 0 occurrences'],
    },
    rollback: { strategy: 'manual', steps: ['Revert the change set.'] },
    reasoning: {
      proposer: 'rule:dependency.missing-lockfile',
      reasoning_trace: 'Manifest with dependencies and no lockfile in its directory or any ancestor (workspace root)',
    },
    locations: [{ file: 'package.json', start_line: 1, start_column: 1 }],
    related: [],
    status: 'proposed',
    assumptions: [
      'Effort = 0.5h + 0.1h × 1 occurrence = 0.6h (rule estimate, not measured).',
      'Confidence = detection precision of the rule (Manifest with dependencies and no lockfile), weighted by occurrences.',
    ],
    tags: ['dependency.missing-lockfile', 'security'],
    // what the server computes for this opportunity: one medium location (3) × 0.95 ÷ 1 hour
    ranking: { rank: 1, of: 4, severity_total: 3, confidence: 0.95, occurrences: 1, effort_hours: 1, priority: 2.85, formula: 'severity 3 (1 location) × confidence 95% ÷ 1 hour of effort = 2.85' },
    created_at: '2026-11-27T20:25:41.387Z',
    updated_at: '2026-11-27T20:25:41.387Z',
    ...overrides,
  };
}

/** What a server answers of what nobody set yet, a language model and re-analysis on push; null for any other URL. */
export function answerUnset(url: string): Response | null {
  if (url === '/api/v1/model') return jsonResponse({ data: { in_use: null, providers: [{ id: 'anthropic', name: 'Anthropic', needs_key: true, needs_address: false, keys_at: null }] } });
  return url === '/api/v1/push-hook' ? jsonResponse({ data: { configured: false, createdAt: null, createdBy: null, path: '/api/v1/hooks/push', url: null, hosts: [] } }) : null;
}

/** A fetch Response stand-in. */
export function jsonResponse(body: unknown, status = 200): Response {
  return new Response(body === null ? null : JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}
