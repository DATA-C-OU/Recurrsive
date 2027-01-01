import { z } from 'zod';

// ---------------------------------------------------------------------------
// Category & Severity Enums
// ---------------------------------------------------------------------------

/**
 * High-level categories that an opportunity, risk, or debt item can
 * belong to. Used for filtering, routing to specialist agents, and
 * dashboard grouping.
 */
export const OpportunityCategorySchema = z.enum([
  'architecture',
  'performance',
  'security',
  'cost',
  'ai_quality',
  'reliability',
  'ux',
  'accessibility',
  'privacy',
  'compliance',
  'developer_experience',
  'product',
  'data',
  'documentation',
  'infrastructure',
]);

/** Inferred TypeScript type for {@link OpportunityCategorySchema}. */
export type OpportunityCategory = z.infer<typeof OpportunityCategorySchema>;

/**
 * Discriminates whether a finding represents a proactive improvement
 * (opportunity), a forward-looking risk, or existing technical debt.
 */
export const OpportunityTypeSchema = z.enum(['opportunity', 'risk', 'debt']);

/** Inferred TypeScript type for {@link OpportunityTypeSchema}. */
export type OpportunityType = z.infer<typeof OpportunityTypeSchema>;

export { CHECK_YOURSELF, OPPORTUNITY_KINDS } from '../words.js';

/**
 * Severity level following a five-tier model from critical down to
 * informational.
 */
export const SeveritySchema = z.enum(['critical', 'high', 'medium', 'low', 'info']);

/** Inferred TypeScript type for {@link SeveritySchema}. */
export type Severity = z.infer<typeof SeveritySchema>;

/**
 * Lifecycle status of an opportunity from initial proposal through
 * validation or archival.
 */
export const OpportunityStatusSchema = z.enum([
  'proposed',
  'accepted',
  'rejected',
  'in_progress',
  'implemented',
  'validated',
  'archived',
]);

/** Inferred TypeScript type for {@link OpportunityStatusSchema}. */
export type OpportunityStatus = z.infer<typeof OpportunityStatusSchema>;

// ---------------------------------------------------------------------------
// Supporting Schemas
// ---------------------------------------------------------------------------

/**
 * A piece of evidence supporting (or refuting) a finding or
 * opportunity. Links back to entities in the knowledge graph via
 * `entity_ids`.
 */
export const EvidenceSchema = z.object({
  /** Globally unique identifier (UUID v4). */
  id: z.uuid(),
  /** Kind of evidence. */
  type: z.enum([
    'code',
    'telemetry',
    'metric',
    'trace',
    'log',
    'test',
    'review',
    'ticket',
    'benchmark',
    'historical',
  ]),
  /** Human-readable source label (e.g. collector or analyzer ID). */
  source: z.string(),
  /** Natural language description of the evidence. */
  description: z.string(),
  /** Arbitrary structured data payload. */
  data: z.record(z.string(), z.unknown()).optional(),
  /** IDs of knowledge-graph entities this evidence relates to. */
  entity_ids: z.array(z.uuid()),
  /** ISO-8601 timestamp of when this evidence was collected. */
  collected_at: z.iso.datetime(),
  /** Confidence in the evidence quality (0–1). */
  confidence: z.number().min(0).max(1),
});

/** Inferred TypeScript type for {@link EvidenceSchema}. */
export type Evidence = z.infer<typeof EvidenceSchema>;

/**
 * What `data` holds for `historical` evidence made from the git history: the
 * commits a rule counted for a file, so that whoever reads the finding (a
 * person on any surface, or the model that checks it) reads the same commits
 * the rule did. Never an author.
 */
export const HistoryEvidenceSchema = z.object({
  /** The file whose history this is (the first of the two, for a pair). */
  file: z.string(),
  /** The commits listed, newest first. */
  commits: z.array(z.object({
    /** The first ten characters of the commit's id. */
    id: z.string(),
    /** Its commit time (ISO). */
    at: z.string(),
    /** Its subject line, credentials and e-mail addresses redacted. */
    subject: z.string(),
    /** The rule read its subject as a repair. */
    fix: z.boolean(),
  })),
  /** How many commits the rule counted; more than are listed when the list was cut. */
  total: z.number().int().nonnegative(),
});
export type HistoryEvidence = z.infer<typeof HistoryEvidenceSchema>;

/**
 * How (and whether) an impact was quantified. Numbers appear only when they
 * are computed from collected evidence with a stated formula; otherwise the
 * impact is explicitly `not_quantified` and explained qualitatively.
 */
export const QuantifiedImpactSchema = z.object({
  status: z.literal('quantified'),
  /** What was computed (e.g. the cost of an endpoint's model calls). */
  metric: z.string(),
  unit: z.string(),
  low: z.number(),
  high: z.number(),
  /** What the numbers are over (e.g. a month). */
  period: z.string().optional(),
  /** How the numbers were computed from the evidence. */
  formula: z.string(),
  assumptions: z.array(z.string()),
  /** Evidence IDs the inputs came from. */
  evidence_ids: z.array(z.string()),
});
export type QuantifiedImpact = z.infer<typeof QuantifiedImpactSchema>;

/** {@link QuantifiedImpactSchema}, or what is missing for it. */
export const ImpactQuantificationSchema = z.discriminatedUnion('status', [
  QuantifiedImpactSchema,
  z.object({
    status: z.literal('not_quantified'),
    /** Which data would allow quantification (e.g. "LLM usage from Langfuse"). */
    missing_data: z.array(z.string()),
  }),
]);
export type ImpactQuantification = z.infer<typeof ImpactQuantificationSchema>;

/** A measure an opportunity moves, and how. */
export const ImpactMetricSchema = z.object({
  name: z.string(),
  current_value: z.union([z.string(), z.number()]).optional(),
  expected_value: z.union([z.string(), z.number()]).optional(),
  change_percent: z.number().optional(),
  direction: z.enum(['increase', 'decrease', 'unchanged']).optional(),
});
export type ImpactMetric = z.infer<typeof ImpactMetricSchema>;

/**
 * Quantified impact assessment for an opportunity.
 */
export const ImpactSchema = z.object({
  /** One-line summary of the impact. */
  summary: z.string(),
  /** Evidence-based quantification, or an explicit statement that there is none. */
  quantification: ImpactQuantificationSchema.optional(),
  /** Quantified metrics affected by this opportunity. */
  metrics: z.array(ImpactMetricSchema),
  /** Service names affected. */
  affected_services: z.array(z.string()),
  /** Description of affected user segment. */
  affected_users: z.string().optional(),
  /** Qualitative business value statement. */
  business_value: z.string().optional(),
  /** Cost of inaction per unit time (compound interest metaphor). */
  interest_rate: z.string().optional(),
});

/** Inferred TypeScript type for {@link ImpactSchema}. */
export type Impact = z.infer<typeof ImpactSchema>;

/** What a finding already knows of its impact, before it is an opportunity. */
export const EstimatedImpactSchema = ImpactSchema.partial();
export type EstimatedImpact = z.infer<typeof EstimatedImpactSchema>;

/**
 * T-shirt sizing and dependency info for effort estimation.
 */
export const EffortEstimateSchema = z.object({
  /** Rough t-shirt size. */
  t_shirt: z.enum(['xs', 's', 'm', 'l', 'xl']),
  /** Estimated engineering hours. */
  estimated_hours: z.number().optional(),
  /** Estimated calendar days. */
  estimated_days: z.number().optional(),
  /** Skills / expertise areas required. */
  skills_required: z.array(z.string()),
  /** IDs of prerequisite opportunities. */
  dependencies: z.array(z.string()),
});

/** Inferred TypeScript type for {@link EffortEstimateSchema}. */
export type EffortEstimate = z.infer<typeof EffortEstimateSchema>;

/**
 * Risk assessment for implementing an opportunity.
 */
export const RiskAssessmentSchema = z.object({
  /** Overall risk level. */
  level: z.enum(['critical', 'high', 'medium', 'low', 'negligible']),
  /** Narrative description of the risk. */
  description: z.string(),
  /** Concrete mitigation steps. */
  mitigations: z.array(z.string()),
  /** Estimated cost or consequence of taking no action (the "interest rate" of inaction). */
  cost_of_inaction: z.string().optional(),
});

/** Inferred TypeScript type for {@link RiskAssessmentSchema}. */
export type RiskAssessment = z.infer<typeof RiskAssessmentSchema>;

/**
 * Plan for validating that an implemented opportunity achieved its
 * expected impact.
 */
export const ValidationPlanSchema = z.object({
  /** Ordered validation steps. */
  steps: z.array(
    z.object({
      description: z.string(),
      type: z.enum([
        'automated_test',
        'manual_test',
        'a_b_test',
        'benchmark',
        'review',
        'monitoring',
      ]),
      duration: z.string().optional(),
    }),
  ),
  /** Criteria that must be met for the opportunity to be considered validated. */
  success_criteria: z.array(z.string()),
  /** How long to monitor after deployment. */
  monitoring_duration: z.string().optional(),
  /**
   * What verifies a fix: the next analysis, once the rule no longer finds it
   * in the code, or the history, for a rule that reads the git history (its
   * steps say what in the history has to change, and when that can be).
   */
  verified_by: z.enum(['next_analysis', 'history']).optional(),
  /**
   * What no analysis can see of the fix, and a person has to do or look at:
   * a password that was taken out of the code works until it is replaced.
   */
  check_yourself: z.string().optional(),
});

/** Inferred TypeScript type for {@link ValidationPlanSchema}. */
export type ValidationPlan = z.infer<typeof ValidationPlanSchema>;

/**
 * Rollback plan in case the implementation causes regressions.
 */
export const RollbackPlanSchema = z.object({
  /** Deployment/rollback strategy. */
  strategy: z.enum(['automatic', 'manual', 'feature_flag', 'blue_green', 'canary']),
  /** Ordered rollback steps. */
  steps: z.array(z.string()),
  /** Estimated time to complete rollback. */
  estimated_duration: z.string().optional(),
  /** Description of potential data-level side-effects. */
  data_impact: z.string().optional(),
});

/** Inferred TypeScript type for {@link RollbackPlanSchema}. */
export type RollbackPlan = z.infer<typeof RollbackPlanSchema>;

/**
 * Where an opportunity comes from: what proposed it (`rule:<id>`) and that
 * rule's detection basis.
 */
export const AgentProvenanceSchema = z.object({
  /** What proposed this opportunity: `rule:<rule id>`. */
  proposer: z.string(),
  /** The detection basis of the rule that proposed it. */
  reasoning_trace: z.string().optional(),
});

/** Inferred TypeScript type for {@link AgentProvenanceSchema}. */
export type AgentProvenance = z.infer<typeof AgentProvenanceSchema>;

/**
 * A step on the way to a place: what happens there (`POST /cats`, `runSearch()`), and on which line. A way starts
 * where a request comes in and ends before the place it leads to.
 */
export const WayStepSchema = z.object({ says: z.string(), file: z.string(), start_line: z.number() });

export type WayStep = z.infer<typeof WayStepSchema>;

/** A place another is read beside: what stands there, as it follows a colon (`the same code since that fix`), and on which lines. */
export const PlaceBesideSchema = z.object({ says: z.string(), file: z.string(), start_line: z.number(), end_line: z.number().optional() });

export type PlaceBeside = z.infer<typeof PlaceBesideSchema>;

/**
 * Precise source-code location for a finding or opportunity.
 */
export const SourceLocationSchema = z.object({
  /** File path (relative to repository root). */
  file: z.string(),
  start_line: z.number().optional(),
  end_line: z.number().optional(),
  start_column: z.number().optional(),
  end_column: z.number().optional(),
  repository: z.string().optional(),
  commit: z.string().optional(),
  /** How what is wrong there is reached: the calls that hand a request's data on, or that lead to the work. Absent when it all happens at the place itself. */
  way: z.array(WayStepSchema).optional(),
  /** Another place to read beside it, where what is wrong shows only next to what is right: the copy of the code that was repaired. */
  beside: PlaceBesideSchema.optional(),
  /**
   * How severe it is there, when that is not what it is listed under says:
   * of three shell commands in a file, the one request data reaches. A place
   * without it is as severe as its finding, or as the opportunity that lists it.
   */
  severity: SeveritySchema.optional(),
});

/** Inferred TypeScript type for {@link SourceLocationSchema}. */
export type SourceLocation = z.infer<typeof SourceLocationSchema>;

// ---------------------------------------------------------------------------
// THE OPPORTUNITY — the core output of the entire system
// ---------------------------------------------------------------------------

/**
 * An Opportunity is the primary output artifact of the product
 * runtime.  It represents a concrete, evidence-backed suggestion for
 * improving the target software system — whether that is a proactive
 * improvement, an identified risk, or existing technical debt.
 *
 * Every opportunity goes through a lifecycle:
 *   proposed → accepted/rejected → in_progress → implemented → validated → archived
 */
/** LLM-written narrative for an opportunity. Never carries scores or figures. */
/** The model's reading of one location whose code it was shown: does the code there do what the rule says? */
export const FindingVerdictSchema = z.enum(['confirmed', 'likely_false_positive', 'unclear']);
export type FindingVerdict = z.infer<typeof FindingVerdictSchema>;

/** A line a debater relies on: where it is (`path:line`, as the evidence numbers it) and words copied from it. */
export const CitationSchema = z.object({ at: z.string(), quote: z.string() });
export type Citation = z.infer<typeof CitationSchema>;

/** Something the repository was asked for: the definition of a name, or every place a text appears. */
export const LookupSchema = z.object({ kind: z.enum(['definition', 'mentions']), term: z.string() });
export type Lookup = z.infer<typeof LookupSchema>;

/**
 * One round of a debate on a verdict: evidence the readers had not seen is
 * added, a challenger tries to prove the verdict wrong from it, and, when it
 * proposes another verdict, the holder of the verdict answers.
 */
export const DebateRoundSchema = z.object({
  /** What the repository was asked for this round (the first round's are chosen by rule; later ones were asked for by the debaters). */
  lookups: z.array(LookupSchema),
  /** What was shown that had not been shown before, one label each (e.g. `definition of keep at src/a.ts:12-30`). */
  evidence: z.array(z.string()),
  /** The challenger's answer; absent when the exchange failed. */
  challenge: z.object({
    /** The verdict stands against this evidence. */
    stands: z.boolean(),
    verdict: FindingVerdictSchema,
    reason: z.string(),
    cites: z.array(CitationSchema),
    /** It proposed another verdict without citing a line it was shown, twice: an objection that is not grounded does not count. */
    ungrounded: z.boolean().optional(),
  }).optional(),
  /** The answer to a challenge: conceding, or holding with the lines that answer it. */
  defense: z.object({
    concedes: z.boolean(),
    reason: z.string(),
    cites: z.array(CitationSchema),
    /** It held without citing a line it was shown, twice: a defense that is not grounded counts as conceding. */
    ungrounded: z.boolean().optional(),
  }).optional(),
});
export type DebateRound = z.infer<typeof DebateRoundSchema>;

export const DebateOutcomeSchema = z.enum(['upheld', 'changed', 'disputed', 'unresolved']);
export type DebateOutcome = z.infer<typeof DebateOutcomeSchema>;

/**
 * A verdict checked against more of the repository than its first reading
 * saw. The judge is a rule, not a model: a verdict changes only when a
 * challenger cites lines it was shown and the holder concedes or cannot cite
 * lines that answer it; two grounded readings that still disagree after the
 * last round leave the verdict "unclear" (disputed); an exchange that failed
 * leaves the first reading as it was (unresolved).
 */
export const FindingDebateSchema = z.object({
  outcome: DebateOutcomeSchema,
  /** The first reading, before the debate. */
  first: z.object({ verdict: FindingVerdictSchema, reason: z.string() }),
  rounds: z.array(DebateRoundSchema),
  /** Why the debate could not finish, when unresolved. */
  error: z.string().optional(),
  model: z.string(),
  generated_at: z.iso.datetime(),
  /** SHA-256 of the reading it debated and every piece of evidence shown: the debate stands while they are unchanged. */
  input_hash: z.string(),
});
export type FindingDebate = z.infer<typeof FindingDebateSchema>;

/** One location's reading: the verdict (after its debate, when it had one) and why. */
export const FindingReadingSchema = z.object({
  location: z.string(),
  verdict: FindingVerdictSchema,
  reason: z.string(),
  debate: FindingDebateSchema.optional(),
  /**
   * SHA-256 of what the reading rests on: the rule and what it says is at
   * stake, and the code at this place, without the numbers of its lines. The
   * reading stands while they are the same, whatever becomes of the others.
   */
  rests_on: z.string().optional(),
});
export type FindingReading = z.infer<typeof FindingReadingSchema>;

export const OpportunityExplanationSchema = z.object({
  /** What is wrong here and why it matters for this project. */
  summary: z.string(),
  /** Each location whose code the model was shown, checked: a reading, never a change to the findings. */
  findings: z.array(FindingReadingSchema),
  /** What its priority is made of and whether this project makes it more or less urgent than its rank suggests (no new number). */
  priority: z.string(),
  /** What the work consists of here and whether the rule's estimate looks low or high for this code (no new number). */
  effort: z.string(),
  /** An ordered fix plan referring to its locations. */
  steps: z.array(z.string()),
  caveats: z.array(z.string()),
  model: z.string(),
  generated_at: z.iso.datetime(),
  /**
   * The places the model was given, as it was given them (`src/a.ts:12`) and
   * in that order: when the code moves and says the same, what was written of
   * a line is found again at the line it is now.
   */
  places: z.array(z.string()).optional(),
  /**
   * SHA-256 of everything the model was given (prompt, evidence, code
   * excerpts) but the numbers of the lines. The explanation stands while the
   * same would be sent, and is reused instead of asking again; once it
   * differs it is stale.
   */
  input_hash: z.string(),
});
export type OpportunityExplanation = z.infer<typeof OpportunityExplanationSchema>;

/**
 * The analysis brief: the model's reading of a whole analysis (the ranked open
 * opportunities, their explanations and the health index together). It says
 * where to start, what looks like noise here and what drives the health
 * index; it changes no number or rank.
 */
export const ProjectBriefSchema = z.object({
  /** The state of the project as the analysis shows it, and what changed since the previous one. */
  summary: z.string(),
  /** Where to start, in order, and why (an order that differs from the rank says why). */
  start_with: z.array(z.object({ opportunity_id: z.string(), why: z.string() })),
  /** Open opportunities whose findings look mostly like false positives here, and why. */
  likely_noise: z.array(z.object({ opportunity_id: z.string(), why: z.string() })),
  /** What drives the health index and what would move it most. */
  health: z.string(),
  model: z.string(),
  generated_at: z.iso.datetime(),
  /** SHA-256 of everything the model was given; the brief is reused while it is unchanged. */
  input_hash: z.string(),
});
export type ProjectBrief = z.infer<typeof ProjectBriefSchema>;

/** What the reasoning step of a run did. */
export interface ReasoningRecord {
  /** Whether the run asked for the model's readings (the request, or the analysis default). */
  requested: boolean;
  /** Open opportunities the step covered (every one: decided opportunities are not asked about again). */
  considered: number;
  /** Explanations written by the model in this run. */
  explained: number;
  /** Explanations kept from an earlier run: the same input, so the model was not asked again. */
  reused: number;
  failed: number;
  /** Explanations dropped because what they described changed. */
  stale_dropped: number;
  /** The model that answered. */
  model?: string;
  /** Why the step did not run, or the first failure. */
  error?: string;
  /** Each opportunity left without an explanation by a failure, and why (the next run tries again). */
  failures?: Array<{ opportunity_id: string; error: string }>;
  /**
   * How long the step took in this run, in milliseconds, when the model was
   * asked: part of the run's duration, and most of it on a first run.
   */
  duration_ms?: number;
  /** Tokens the model was sent and wrote in this run, every part together (none when everything was reused). */
  usage?: { input_tokens: number; output_tokens: number };
  /**
   * The debate on verdicts: how many the model debated in this run, how many
   * debates were kept from an earlier one (the code they read unchanged) or
   * dropped (it changed), and how the debated verdicts of the open
   * opportunities stand, whichever run debated them.
   */
  debate?: {
    debated: number;
    reused: number;
    upheld: number;
    changed: number;
    disputed: number;
    unresolved: number;
    stale_dropped: number;
    /** The first failure, when a debate could not finish (the next run holds it again). */
    error?: string;
  };
  /** What happened to the analysis brief (requested runs only); `none` when no opportunity was open. */
  brief?: { status: 'written' | 'reused' | 'failed' | 'none'; error?: string };
}

export const OpportunitySchema = z.object({
  /** Globally unique identifier (UUID v4). */
  id: z.uuid(),
  /** Human-readable title. */
  title: z.string(),
  /** Whether this is an opportunity, risk, or debt item. */
  type: OpportunityTypeSchema,
  /** High-level category. */
  category: OpportunityCategorySchema,
  /** Severity / priority. */
  severity: SeveritySchema,
  /** Clear statement of the problem or gap. */
  problem: z.string(),
  /** Supporting evidence from collectors and analyzers. */
  evidence: z.array(EvidenceSchema),
  /** Actionable recommendation. */
  recommendation: z.string(),
  /** Quantified expected impact. */
  expected_impact: ImpactSchema,
  /** Overall confidence in the opportunity (0–1). */
  confidence: z.number().min(0).max(1),
  /** Effort estimation. */
  effort: EffortEstimateSchema,
  /** Risk assessment for implementing this change. */
  risk: RiskAssessmentSchema,
  /** How to validate success post-implementation. */
  validation: ValidationPlanSchema,
  /** How to roll back if things go wrong. */
  rollback: RollbackPlanSchema,
  /** Which agents proposed / debated this opportunity. */
  reasoning: AgentProvenanceSchema,
  /** Source locations relevant to this opportunity. */
  /**
   * The severity this opportunity removes: the weight of each problem at its
   * own severity, summed (one problem a location, at the location's severity,
   * or one for a finding whose locations are parts of one problem). The
   * ranking's cost of delay; computed when the opportunity is built.
   */
  severity_total: z.number().nonnegative().optional(),
  locations: z.array(SourceLocationSchema),
  /** IDs of related opportunities. */
  related: z.array(z.uuid()),
  /** Current lifecycle status. */
  status: OpportunityStatusSchema,
  /**
   * What the rule that found this detects, as the rule stated it when the
   * opportunity was last built (never the text calibrated with a project's
   * decisions). Two analyses compare as before and after only when this is
   * the same in both: a rule that changed in between checked something else.
   */
  rule_basis: z.string().optional(),
  /** What the rest of the world calls what its rule finds, the most common name first; an entry of a public catalog (`CWE-89`) with its address there and the tag readers of SARIF know. */
  known_as: z.array(z.object({ name: z.string(), address: z.url().optional(), tag: z.string().optional() })).optional(),
  /**
   * The files this was found in, each with the hash of its content when the
   * opportunity was last built. The next analysis tells from it whether the
   * code at its place changed: one the rule no longer reports is a fix when
   * it did, and only "no longer detected" when it did not. Absent on one
   * built before this was recorded.
   */
  found_in: z.record(z.string(), z.string()).optional(),
  /**
   * What was there: how many of its places, at each severity or above, the
   * code has not added since it was first found. All of them at a project's
   * first analysis, and whenever nothing shows that the code added one (a rule
   * or a version that sees more, an advisory published on a package the
   * project already had, a history that moved); fewer once some are fixed,
   * and never more by a change to the code. The gate fails on what the
   * places exceed it by. Absent on one kept before this was recorded: all it
   * has was there.
   */
  baseline: z.record(SeveritySchema, z.number().int().nonnegative()).optional(),
  /**
   * Where what the code added is: the files that held more of its places
   * than they had, in the analyses that saw the code add to it. Kept while
   * it has more places than were there, so that what fails a gate is shown
   * where it is, and not at the first of hundreds of places that were there.
   */
  added_in: z.array(z.string()).optional(),
  /** Human- or agent-authored reason for acceptance/rejection. */
  decision_reason: z.string().optional(),
  /**
   * Set on a rejected opportunity: `true` when the person rejected it because
   * the finding is wrong here (a false positive, which lowers the rule's
   * confidence for this project), `false` when it is real but not worth doing.
   * Every rejection carries it; other statuses never do.
   */
  false_positive: z.boolean().optional(),
  /** Assumptions made during analysis — critical for trust and explainability. */
  assumptions: z.array(z.string()).optional(),
  /** Free-form tags for filtering and grouping. */
  tags: z.array(z.string()).optional(),
  /** Measured impact after implementation (filled post-validation). */
  actual_impact: ImpactSchema.optional(),
  explanation: OpportunityExplanationSchema.optional(),
  /**
   * The readings of places whose code says the same since, kept when the
   * explanation they were part of no longer holds (a place more, another
   * number): the next explanation is written with them, and reads the others.
   * None beside an explanation, which has its own.
   */
  readings: z.array(FindingReadingSchema).optional(),
  /** ISO-8601 creation timestamp. */
  created_at: z.iso.datetime(),
  /** ISO-8601 last-update timestamp. */
  updated_at: z.iso.datetime(),
  /** ISO-8601 timestamp of when the change was deployed. */
  implemented_at: z.iso.datetime().optional(),
  /** ISO-8601 timestamp of when validation completed. */
  validated_at: z.iso.datetime().optional(),
  /**
   * How a closed opportunity was closed by re-analysis: `verified` (its rule
   * stopped reporting it after it was accepted, or after the code it was
   * found in changed) or `no_longer_detected` (it stopped being reported
   * with no change to the code it was found in and without having been
   * accepted, or its rule changed between the two analyses)
   * or `suppressed` (every location is suppressed in the repository with a
   * ignore comment or the ignore file). Absent when a person
   * closed it.
   */
  resolution: z.enum(['verified', 'no_longer_detected', 'suppressed']).optional(),
  /**
   * When an analysis opened it again after it had been closed: found again after it was verified as fixed, or
   * found in more places than when it was rejected as a false positive. Kept until somebody decides on it.
   */
  came_back_at: z.iso.datetime().optional(),
  /**
   * What the latest decision replaced and when, so that it can be undone as if
   * it had not been made. Gone with the next analysis, which judges what is
   * decided then, and once it is undone.
   */
  before_decision: z.object({
    at: z.iso.datetime(),
    status: OpportunityStatusSchema,
    decision_reason: z.string().optional(),
    false_positive: z.boolean().optional(),
    came_back_at: z.iso.datetime().optional(),
    implemented_at: z.iso.datetime().optional(),
  }).optional(),
});

/** Inferred TypeScript type for {@link OpportunitySchema}. */
export type Opportunity = z.infer<typeof OpportunitySchema>;

/** What the model read at the places of an opportunity: with its explanation, or kept from the one before. */
export const readingsOf = (o: Pick<Opportunity, 'explanation' | 'readings'>): readonly FindingReading[] => o.explanation?.findings ?? o.readings ?? [];
