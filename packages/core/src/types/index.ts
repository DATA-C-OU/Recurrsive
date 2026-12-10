/**
 * @module @recurrsive/core/types
 *
 * Barrel export for all Recurrsive type definitions and Zod schemas.
 *
 * @packageDocumentation
 */

// Entities
export {
  EntityTypeSchema,
  EntitySchema,
  SourceLocationRefSchema,
  type EntityType,
  type Entity,
  type SourceLocationRef,
} from './entities.js';

// Relationships
export {
  RelationTypeSchema,
  RelationshipSchema,
  type RelationType,
  type Relationship,
} from './relationships.js';

// Opportunities (core output)
export {
  OpportunityCategorySchema,
  OpportunityTypeSchema,
  SeveritySchema,
  OpportunityStatusSchema,
  EvidenceSchema,
  HistoryEvidenceSchema,
  ImpactSchema,
  ImpactQuantificationSchema,
  OpportunityExplanationSchema,
  FindingVerdictSchema,
  CitationSchema,
  LookupSchema,
  DebateRoundSchema,
  DebateOutcomeSchema,
  FindingDebateSchema,
  FindingReadingSchema,
  ProjectBriefSchema,
  EffortEstimateSchema,
  RiskAssessmentSchema,
  ValidationPlanSchema,
  RollbackPlanSchema,
  AgentProvenanceSchema,
  SourceLocationSchema,
  OpportunitySchema,
  type OpportunityCategory,
  type OpportunityType,
  type Severity,
  type OpportunityStatus,
  type Evidence,
  type HistoryEvidence,
  type Impact,
  type ImpactQuantification,
  type OpportunityExplanation,
  type FindingVerdict,
  type Citation,
  type Lookup,
  type DebateRound,
  type DebateOutcome,
  type FindingDebate,
  type FindingReading,
  type ProjectBrief,
  type EffortEstimate,
  type RiskAssessment,
  type ValidationPlan,
  type RollbackPlan,
  type AgentProvenance,
  type SourceLocation,
  type Opportunity,
} from './opportunities.js';

// Findings
export { FindingSchema, type Finding } from './findings.js';

// Analyzers
export {
  AnalyzerMetadataSchema,
  type GraphClient,
  type AnalysisHistory,
  type AnalyzerConfig,
  type AnalysisContext,
  type ProjectInfo,
  type Analyzer,
  type AnalyzerMetadata,
  type EvidenceState,
  type EvidenceRequirementResult,
  type RuleExecutionResult,
} from './analyzers.js';

// Evolution
export {
  MaturityDimensionSchema,
  MaturityLevelSchema,
  type MaturityDimension,
  type MaturityLevel,
  type MaturityScore,
  type MaturityChange,
  type SnapshotDelta,
  type EvolutionSnapshot,
  type TrendDataPoint,
  type TrendSeries,
  type EvolutionTimeline,
} from './evolution.js';

// Experiments
export {
  ExperimentStatusSchema,
  type ExperimentStatus,
  type ExperimentVariant,
  type ExperimentMetric,
  type MetricObservation,
  type ExperimentResult,
  type Experiment,
} from './experiments.js';

// Gate
export {
  GateThresholdSchema,
  GateLevelsSchema,
  GateRulesSchema,
  DEFAULT_GATE_RULES,
  type GateThreshold,
  type GateLevels,
  type GateRules,
  type GateRuleSource,
  type GateHit,
  type GateRulesInForce,
  type GateVerdict,
} from './gate.js';

// Config
export { RecurrsiveConfigSchema, type RecurrsiveConfig } from './config.js';

export type * from './facts.js';
