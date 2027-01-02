/**
 * @module opportunities
 *
 * Barrel export for the opportunities package.
 *
 * @packageDocumentation
 */

// Manager
export { OpportunityManager, OpportunityNotFoundError, InvalidTransitionError, NothingToUndoError, STATUS_TRANSITIONS } from './manager.js';
export { CLOSED_STATUSES, isClosed } from './status.js';
export { addedTo, placesOf } from './baseline.js';
export type { Added } from './baseline.js';
export type { OpportunityFilters } from './manager.js';

// Ranking
export { priority, priorityBreakdown, priorityFormula, rankingOf, rankOpportunities, severityTotal, SEVERITY_WEIGHT, SEVERITY_WEIGHTS_TEXT } from './ranking.js';

// Deterministic builder (findings → opportunities)
export { buildOpportunities, tShirt } from './builder.js';
export type { BuildOptions, ImpactEstimator } from './builder.js';
export type { PriorityBreakdown, Ranking } from './ranking.js';

// What an opportunity is made of, case by case, with the code of each
export { caseOf, casesOf, stepIsFor } from './cases.js';
export type { CasesSize, OpportunityCase, OpportunityCases, OpportunityStep } from './cases.js';

// What to do now
export { INBOX_SECTIONS, inboxOf } from './inbox.js';
export type { Inbox, InboxAction, InboxInput, InboxItem, InboxSection, InboxSectionKey } from './inbox.js';

// SARIF export
export { exportToSarif } from './sarif.js';

// Outcome verification and calibration feedback
export { describeOutcomes, isOutcomeKind, isRecountCause, judgeRun, outcomeCounts, outcomeLines, outcomesTogether, reconcileOpportunities, ruleFeedback, ruleOf, settleRun } from './outcomes.js';
export type { Judgment, Outcome, OutcomeKind, ReconcileResult, ReconcileScope, RecountCause } from './outcomes.js';
