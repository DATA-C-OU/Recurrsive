/**
 * @module core
 *
 * Core type system, Zod schemas, utilities, and constants for the
 * packages.
 *
 * This package contains no runtime logic beyond utilities — it is the
 * shared vocabulary that all other packages depend on.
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
  CHECK_YOURSELF,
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
  readingsOf,
  type ProjectBrief,
  type ReasoningRecord,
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
  FixStepSchema,
  type Finding,
  type FixStep,
  changedLines,
  type ChangedLine,
  type RuleExample,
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
  placesAtOrAbove,
  levelAdded,
  type GateThreshold,
  type GateLevels,
  type GateRules,
  type GateRuleSource,
  type GateHit,
  type GateRulesInForce,
  type GateVerdict,
  // Config
  ProjectConfigSchema,
  type ProjectConfig,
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
  withoutLineNumbers,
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
export { agoSaid, durationSaid, inlinePieces } from './words.js';
export type { CodeExcerpt, CodePlace, CodeSource, ExcerptSize, HostedRepository, KeptCode, PlaceAbout, PlaceWithCode } from './code.js';

// ─── Utilities ───────────────────────────────────────────────────────────────

export {
  generateId,
  stableId,
  calibratedPrecision,
  judgedPrecision,
  ID_NAMESPACE,
  nowISO,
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
  credentialsWritten,
  isConfiguration,
  looksLikeRealSecret,
  namesASecret,
  type WrittenCredential,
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
  ProductError,
  ReasoningError,
  GraphError,
  ConfigError,
  batchProcess, Laps,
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
  rulePage,
  namesOf,
  type KnownName,
  canonicalRepository,
  azureRepository,
  cloneAddress,
} from './utils/index.js';

// ─── The product's name ──────────────────────────────────────────────────────

export { PRODUCT, productOf, type Said, type Told } from './product.js';
export { PUSH_HOSTS, TEAM_SYSTEMS, pushHosts, teamSystems, type PushHostId, type TeamSystemId, type TeamUse } from './team-systems.js';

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
