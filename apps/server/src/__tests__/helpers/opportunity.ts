/** An opportunity as the product keeps one, whole: a test says only what it is about. */

import { OpportunitySchema, type Opportunity } from '@recurrsive/core';

export function opportunityOf(said: Partial<Opportunity> = {}): Opportunity {
  return OpportunitySchema.parse({
    id: '00000000-0000-4000-8000-000000000001', title: 'Test opportunity', type: 'debt', category: 'performance', severity: 'high',
    problem: 'What is wrong.', evidence: [], recommendation: 'What to do.', expected_impact: { summary: 'What it changes.', metrics: [], affected_services: [] },
    confidence: 0.9, effort: { t_shirt: 's', estimated_hours: 2, skills_required: [], dependencies: [] },
    risk: { level: 'low', description: 'The change is small.', mitigations: [] },
    validation: { steps: [], success_criteria: [] }, rollback: { strategy: 'manual', steps: [] }, reasoning: { proposer: 'engine' },
    locations: [{ file: 'src/auth.ts', start_line: 1 }], related: [], status: 'proposed',
    created_at: '2024-06-15T00:00:00.000Z', updated_at: '2024-06-15T00:00:00.000Z', ...said,
  });
}
