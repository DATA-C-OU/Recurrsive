import { z } from 'zod';
import { OpportunityCategorySchema, SeveritySchema, type OpportunityCategory, type Severity } from './opportunities.js';

/**
 * The gate: whether a project may be said to pass, read from its open
 * opportunities. One primitive on every surface (the CLI's exit code, the
 * API, MCP, the project's Overview). It asks two things of an open
 * opportunity: whether the code has added to what was there when it was
 * first found (`fail_on_added`), and how severe it is, whenever it came
 * (`fail_on`). So a codebase that existed before anybody looked is not
 * failed for all it holds, and is held to holding no more of it. Because it
 * reads open opportunities, a recorded decision (rejected, with its reason)
 * or a verified fix clears it.
 *
 * A project keeps its own rules in its repository, under `gate` in its
 * configuration; without them the defaults apply.
 */

/**
 * How many places something has at each severity or above, the most severe
 * first: the one measure by which a change and the gate say what was added.
 * A count alone would call a place made more severe no change, and a new
 * place of low severity as grave as the opportunity it joins.
 */
export function placesAtOrAbove(severities: readonly Severity[]): number[] {
  const levels = SeveritySchema.options;
  return levels.map((_, level) => severities.filter((s) => levels.indexOf(s) <= level).length);
}

/** The most severe level at which there are more places `now` than there `were`; undefined when there are no more at any. */
export function levelAdded(were: readonly number[], now: readonly number[]): Severity | undefined {
  return SeveritySchema.options[now.findIndex((n, level) => n > (were[level] ?? 0))];
}

/** A severity at or above which an open opportunity fails the gate or warns; `none`: nothing does. */
export const GateThresholdSchema = z.enum([...SeveritySchema.options, 'none']);

/** Inferred TypeScript type for {@link GateThresholdSchema}. */
export type GateThreshold = z.infer<typeof GateThresholdSchema>;

/**
 * The thresholds of one category or one rule: what it states replaces the
 * project's, what it leaves out is the project's. Its `fail_on` alone speaks
 * for what the code added too: `{ fail_on: none }` spares it whole.
 */
export const GateLevelsSchema = z.strictObject({
  /** At or above this severity an open opportunity fails the gate, whenever it came. */
  fail_on: GateThresholdSchema.optional(),
  /** At or above this severity what the code added to an opportunity fails the gate. Left out beside a `fail_on`: that one. */
  fail_on_added: GateThresholdSchema.optional(),
  /** At or above this severity (and below `fail_on`) it warns. */
  warn_on: GateThresholdSchema.optional(),
});

/** Inferred TypeScript type for {@link GateLevelsSchema}. */
export type GateLevels = z.infer<typeof GateLevelsSchema>;

/** What a project that states nothing is held to: anything critical, and what the code added at high. */
const DEFAULT_FAIL_ON = { fail_on: 'critical', fail_on_added: 'high' } as const;

/**
 * A project's gate rules. The most specific statement wins: a rule's, then
 * its category's, then the project's. A key this schema does not name is an
 * error, never dropped: a misspelled rule would otherwise gate nothing.
 *
 * Two thresholds fail the gate. `fail_on` is for an open opportunity as it
 * stands, whenever it came. `fail_on_added` is for what the code added: an
 * opportunity with more places than were there when it was first found,
 * judged at the severity of the places added, and a finding a change
 * introduces. What reaches `fail_on` fails either way.
 *
 * A project that states neither is held to anything critical, and to what
 * the code added at high: so one that was there before anybody looked is not
 * failed for all it holds, and is held to holding no more of it. One that
 * states `fail_on` alone has said its one threshold for everything, added or
 * not: `fail_on: high` is the gate that holds a project to all it holds.
 */
export const GateRulesSchema = z.strictObject({
  /** At or above this severity an open opportunity fails the gate, whenever it came (default `critical`). */
  fail_on: GateThresholdSchema.optional(),
  /** At or above this severity what the code added fails the gate (default `high`; beside a stated `fail_on`, that one). */
  fail_on_added: GateThresholdSchema.optional(),
  /** At or above this severity an open opportunity that does not fail warns (default `medium`). */
  warn_on: GateThresholdSchema.default('medium'),
  /** Thresholds of a category's opportunities. */
  categories: z.partialRecord(OpportunityCategorySchema, GateLevelsSchema).default({}),
  /** Thresholds of one rule's opportunity, by rule ID (`security.sql-injection`). */
  rules: z.record(z.string(), GateLevelsSchema).default({}),
}).transform((stated) => ({
  ...stated,
  fail_on: stated.fail_on ?? DEFAULT_FAIL_ON.fail_on,
  fail_on_added: stated.fail_on_added ?? stated.fail_on ?? DEFAULT_FAIL_ON.fail_on_added,
}));

/** Inferred TypeScript type for {@link GateRulesSchema}: the rules as they are in force, every threshold said. */
export type GateRules = z.infer<typeof GateRulesSchema>;

/** The gate rules of a project that states none: fail on anything critical and on what the code added at high, warn on medium. */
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
  /**
   * What reached the threshold: `added`, the places the code added to what
   * was there when it was first found; `open`, the opportunity as it stands,
   * whenever it came.
   */
  because: 'added' | 'open';
  /** Of `added`: how many places it has at the threshold's severity or above, how many of them were there, and the files that hold what was added. */
  places?: { now: number; were: number; in: string[] };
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
  /**
   * Open opportunities that would fail it had the code added them, and do
   * not: all they have was there when they were first found. Held where they
   * are: each fails the gate once the code adds to it. In rank order.
   */
  held: GateHit[];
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
