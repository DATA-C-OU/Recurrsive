/**
 * @module @recurrsive/opportunities
 *
 * Barrel export for the opportunities package.
 *
 * @packageDocumentation
 */

// Manager
export { OpportunityManager, OpportunityNotFoundError, InvalidTransitionError, STATUS_TRANSITIONS } from './manager.js';
export { CLOSED_STATUSES, isClosed } from './status.js';
export type { OpportunityFilters } from './manager.js';

// Ranking
export { computeScore, priority, priorityBreakdown, priorityFormula, rankingOf, rankOpportunities, groupByDependency, severityTotal, SEVERITY_WEIGHT, SEVERITY_WEIGHTS_TEXT } from './ranking.js';

// Deterministic builder (findings → opportunities)
export { buildOpportunities, tShirt } from './builder.js';
export type { BuildOptions, ImpactEstimator } from './builder.js';
export type { DependencyGroup, PriorityBreakdown, Ranking } from './ranking.js';

// SARIF export
export { exportToSarif } from './sarif.js';

// Markdown export


// Outcome verification and calibration feedback
export { outcomeCounts, reconcileOpportunities, ruleFeedback } from './outcomes.js';
export type { Outcome, OutcomeKind, ReconcileResult, ReconcileScope } from './outcomes.js';
