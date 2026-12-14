import { z } from 'zod';
import { OpportunityCategorySchema, SeveritySchema, type OpportunityCategory, type Severity } from './opportunities.js';

/**
 * The gate: whether a project may be said to pass, read from its open
 * opportunities. One primitive on every surface (the CLI's exit code, the
 * API, MCP, the project's Overview): an open opportunity at or above a
 * severity fails the gate, one at or above a lower severity warns. Because
 * it reads open opportunities, a recorded decision (rejected, with its
 * reason) or a tracked opportunity validated because its original rule no longer reports the issue clears it.
 *
 * A project keeps its own rules in its repository, under `gate` in its
 * Recurrsive configuration; without them the defaults apply.
 */

/** A severity at or above which an open opportunity fails the gate or warns; `none`: nothing does. */
export const GateThresholdSchema = z.enum([...SeveritySchema.options, 'none']);

/** Inferred TypeScript type for {@link GateThresholdSchema}. */
export type GateThreshold = z.infer<typeof GateThresholdSchema>;

/** The thresholds of one category or one rule: what it states replaces the project's, what it leaves out is the project's. */
export const GateLevelsSchema = z.strictObject({
  /** At or above this severity an open opportunity fails the gate. */
  fail_on: GateThresholdSchema.optional(),
  /** At or above this severity (and below `fail_on`) it warns. */
  warn_on: GateThresholdSchema.optional(),
});

/** Inferred TypeScript type for {@link GateLevelsSchema}. */
export type GateLevels = z.infer<typeof GateLevelsSchema>;

/**
 * A project's gate rules. The most specific statement wins: a rule's, then
 * its category's, then the project's. A key this schema does not name is an
 * error, never dropped: a misspelled rule would otherwise gate nothing.
 */
export const GateRulesSchema = z.strictObject({
  /** At or above this severity an open opportunity fails the gate (default `high`). */
  fail_on: GateThresholdSchema.default('high'),
  /** At or above this severity, and below `fail_on`, an open opportunity warns (default `medium`). */
  warn_on: GateThresholdSchema.default('medium'),
  /** Thresholds of a category's opportunities. */
  categories: z.partialRecord(OpportunityCategorySchema, GateLevelsSchema).default({}),
  /** Thresholds of one rule's opportunity, by rule ID (`security.sql-injection`). */
  rules: z.record(z.string(), GateLevelsSchema).default({}),
});

/** Inferred TypeScript type for {@link GateRulesSchema}. */
export type GateRules = z.infer<typeof GateRulesSchema>;

/** The gate rules of a project that states none: fail on high, warn on medium. */
export const DEFAULT_GATE_RULES: GateRules = GateRulesSchema.parse({});

/** Where the thresholds that judged an opportunity were stated. */
export type GateRuleSource = 'project' | 'category' | 'rule';

/** An open opportunity the gate fails on or warns about. */
export interface GateHit {
  /** The opportunity. */
  id: string;
  title: string;
  severity: Severity;
  category: OpportunityCategory;
  /** The rule that found it, when it names one. */
  rule: string | null;
  /** The threshold it reached. */
  threshold: Severity;
  /** Where that threshold is stated. */
  stated_by: GateRuleSource;
}

/** Where the rules in force come from. */
export interface GateRulesInForce {
  rules: GateRules;
  /** `default`: the project states none; `repository`: its configuration file; `run`: this run's `--fail-on`, over either. */
  source: 'default' | 'repository' | 'run';
  /** The configuration file they were read from, relative to the project root. */
  file?: string;
  /** Why the project's own rules could not be read, when they could not: the gate then fails, saying so. */
  problem?: string;
}

/** The gate's answer for a project as it stands. */
export interface GateVerdict {
  verdict: 'pass' | 'fail';
  /** Open opportunities that fail it, in rank order. */
  failing: GateHit[];
  /** Open opportunities that warn, in rank order. */
  warnings: GateHit[];
  /** Why it does not pass, one sentence per reason; empty when it passes. */
  reasons: string[];
  /** What the rules name that the analysis does not know (a rule that does not exist): said, and gating nothing. */
  notes: string[];
  /** How many open opportunities were judged. */
  open: number;
  /** The rules that judged them, and where they come from. */
  in_force: GateRulesInForce;
}
