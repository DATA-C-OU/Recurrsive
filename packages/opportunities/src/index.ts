/**
 * @module @recurrsive/opportunities
 *
 * Barrel export for the opportunities package.
 *
 * @packageDocumentation
 */

// Manager
export { OpportunityManager, OpportunityNotFoundError, InvalidTransitionError, CLOSED_STATUSES, STATUS_TRANSITIONS } from './manager.js';
export type { OpportunityFilters, ExportFormat } from './manager.js';

// Ranking
export { computeScore, priority, priorityBreakdown, rankingOf, rankOpportunities, groupByDependency, SEVERITY_WEIGHT } from './ranking.js';

// Deterministic builder (findings → opportunities)
export { buildOpportunities, tShirt } from './builder.js';
export type { BuildOptions, ImpactEstimator } from './builder.js';
export type { DependencyGroup, PriorityBreakdown, Ranking } from './ranking.js';

// SARIF export
export { exportToSarif } from './sarif.js';

// Markdown export
export { exportToMarkdown } from './markdown.js';

// Roadmap
export { generateRoadmap, renderRoadmapMarkdown } from './roadmap.js';
export type { PhaseName, RoadmapEntry, RoadmapPhase, Roadmap } from './roadmap.js';

// Outcome verification and calibration feedback
export { reconcileOpportunities, ruleFeedback } from './outcomes.js';
export type { Outcome, OutcomeKind, ReconcileResult, ReconcileScope } from './outcomes.js';
