/**
 * @module @recurrsive/opportunities/status
 *
 * Which opportunities are closed: one definition for the manager, the
 * ranking and every surface that counts open ones.
 */

import type { OpportunityStatus } from '@recurrsive/core';

/** Statuses that need no more work: validated by re-analysis, or closed by a decision. */
export const CLOSED_STATUSES: ReadonlySet<OpportunityStatus> = new Set<OpportunityStatus>(['validated', 'rejected', 'archived']);

/** Whether an opportunity is closed (validated, rejected or archived). */
export function isClosed(opportunity: { status: OpportunityStatus }): boolean {
  return CLOSED_STATUSES.has(opportunity.status);
}
