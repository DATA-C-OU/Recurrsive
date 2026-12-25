/**
 * @module @recurrsive/core
 *
 * Core type system, Zod schemas, utilities, and constants for the
 * Recurrsive packages.
 *
 * This package contains no runtime logic beyond utilities — it is the
 * shared vocabulary that all other Recurrsive packages depend on.
 *
 * @packageDocumentation
 */

// ─── Types & Schemas ─────────────────────────────────────────────────────────

export {
  // Entities
  EntityTypeSchema,
  EntitySchema,
  SourceLocationRefSchema,
  type EntityType,
  type Entity,
  type SourceLocationRef,
  // Relationships
  RelationTypeSchema,
  relationWords,
  RelationshipSchema,
  type RelationType,
  type Relationship,
  // Opportunities
  OpportunityCategorySchema,
  OpportunityTypeSchema,
  OPPORTUNITY_KINDS,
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
  WayStepSchema,
  PlaceBesideSchema,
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
  type WayStep,
  type PlaceBeside,
  type Opportunity,
  // Findings
  FindingSchema,
  type Finding,
  // Analyzers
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
  // Evolution
  MaturityDimensionSchema,
  type MaturityDimension,
  type MaturityScore,
  type MaturityChange,
  type SnapshotDelta,
  type EvolutionSnapshot,
  type TrendDataPoint,
  type TrendSeries,
  type EvolutionTimeline,
  // Experiments
  ExperimentStatusSchema,
  type ExperimentStatus,
  type ExperimentVariant,
  type ExperimentMetric,
  type MetricObservation,
  type ExperimentResult,
  type Experiment,
  // Gate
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
  // Config
  RecurrsiveConfigSchema,
  type RecurrsiveConfig,
} from './types/index.js';
export type * from './types/facts.js';
export type { Judged, RuleFeedback } from './utils/calibration.js';

// ─── The code a result points at ─────────────────────────────────────────────

export {
  placeCount,
  stepAt,
  placesShownWith,
  wayShown,
  placeName,
  placeNames,
  pointsAt,
  placeLine,
  placeShown,
  inCode,
  excerptOf,
  numberedLine,
  renderExcerpt,
  MAX_EXCERPT_LINES,
  CodeExcerptSchema,
  keepCode,
  codeAt,
  placesWithCode,
  whyNoCode,
  KeptCodeSchema,
  gitHubSlug,
  hostedRepository,
  sourceUrl,
  commitUrl,
} from './code.js';
export { inlinePieces } from './words.js';
export type { CodeExcerpt, CodePlace, CodeSource, ExcerptSize, HostedRepository, KeptCode, PlaceAbout, PlaceWithCode } from './code.js';

// ─── Utilities ───────────────────────────────────────────────────────────────

export {
  generateId,
  stableId,
  calibratedPrecision,
  judgedPrecision,
  RECURRSIVE_ID_NAMESPACE,
  nowISO,
  formatDuration,
  formatRunTime,
  listed,
  plural,
  counted,
  estimated,
  hoursSaid,
  effortSaid,
  versionBefore,
  isPreRelease,
  inVersionRanges,
  firstVersionOutside,
  COMPLEX,
  SCREEN_LINES,
  COMPLEX_AT_ANY_LENGTH,
  isComplexFunction,
  historyEvidenceOf,
  commitLine,
  evidenceLines,
  repairsItsFiles,
  SECRET_PATTERNS,
  SECRET_NAME,
  REDACTED_KEY_MATERIAL,
  secretPreview,
  redactSecrets,
  redactSecretLines,
  Logger,
  createLogger,
  logLevel,
  LOG_LEVELS,
  type LogLevel,
  type LogEntry,
  type LoggerOptions,
  RecurrsiveError,
  ReasoningError,
  GraphError,
  ConfigError,
  batchProcess,
  turn,
  inListingOrder,
  ruleOfFinding,
  inTextOrder,
  schemaFields,
  schemaMismatches,
  schemaWords,
  type SchemaField,
  addUnder,
  appendAll,
  largest,
  ANY_ITEM, ANY_NAME,
  isItem,
  leftAfterReading,
  knownName,
  namesOf,
  type KnownName,
} from './utils/index.js';

// ─── Constants ───────────────────────────────────────────────────────────────

export {
  VERSION,
  DEFAULT_OUTPUT_DIRECTORY,
  SEVERITY_WEIGHTS,
  HISTORY_DEFAULTS,
  COMMON_METHODS,
  COMMON_METHODS_PYTHON,
  COMMON_METHODS_GO,
} from './constants/index.js';

// ─── Languages ───────────────────────────────────────────────────────────────

export {
  PROGRAMMING_LANGUAGES,
  PARSED_LANGUAGES,
  PROGRAMMING_LANGUAGE_BY_EXTENSION,
  isProgrammingLanguage,
  holdsTypes, isUnknownKind, packageIsDirectory,
  languageName,
  ecosystemOf,
  COMPONENT_LANGUAGES,
  parsedLanguageNames,
  type ProgrammingLanguageId,
} from './languages.js';
export { WEB_FRAMEWORKS, frameworksWithUnreadRoutes, frameworksWithRoutesRead, namedFrameworks, routeName } from './frameworks.js';
export type { WebFramework } from './frameworks.js';
