import { z } from 'zod';
import {
  OpportunityCategorySchema,
  SeveritySchema,
  SourceLocationSchema,
  EvidenceSchema,
  EstimatedImpactSchema,
} from './opportunities.js';

/**
 * A Finding is the output of an individual analyzer before the
 * reasoning engine promotes it into a full {@link Opportunity}.
 *
 * Findings are raw, unranked observations. The reasoning engine
 * aggregates, deduplicates, and enriches findings into prioritized
 * opportunities through multi-agent debate.
 */
export const FindingSchema = z.object({
  /** Globally unique identifier (UUID v4). */
  id: z.uuid(),
  /** Identifier of the analyzer that produced this finding. */
  analyzer_id: z.string(),
  /** Human-readable title. */
  title: z.string(),
  /** Detailed description of the finding. */
  description: z.string(),
  /** Severity / priority. */
  severity: SeveritySchema,
  /** High-level category. */
  category: OpportunityCategorySchema,
  /** Supporting evidence. */
  evidence: z.array(EvidenceSchema),
  /** Relevant source locations. */
  locations: z.array(SourceLocationSchema),
  /** Optional suggestion for how to fix the issue. */
  suggested_fix: z.string().optional(),
  /** Partial impact estimate (may be incomplete at finding stage). */
  estimated_impact: EstimatedImpactSchema.optional(),
  /** Analyzer's confidence in this finding (0–1). */
  confidence: z.number().min(0).max(1),
  /** Tags for filtering and grouping. */
  tags: z.array(z.string()),
  /** Arbitrary structured metadata from the analyzer. */
  metadata: z.record(z.string(), z.unknown()).optional(),
  /** ISO-8601 creation timestamp. */
  created_at: z.iso.datetime(),
});

/** Inferred TypeScript type for {@link FindingSchema}. */
export type Finding = z.infer<typeof FindingSchema>;

/**
 * One change a finding asks for that other findings of its rule may ask for
 * too: an upgrade that takes several packages along, one command that takes a
 * name after another. A finding carries its part (`metadata.steps`); the
 * parts with one `key` are one change, made once for all of them.
 */
export const FixStepSchema = z.object({
  /** What tells the change from another one of the same rule. */
  key: z.string(),
  /** What to do, in a sentence or two. */
  says: z.string(),
  /** What the finding brings to it, by name: a package. */
  about: z.array(z.string()),
  /** The command that does it, where there is one: how it begins, the option that stands before each name when it takes one, the names the finding adds, and a command to run after it. */
  run: z.object({
    command: z.string(),
    option: z.string().optional(),
    with: z.array(z.string()),
    then: z.string().optional(),
    /** The directory of the project to run it in ('' for its own). */
    dir: z.string(),
  }).optional(),
});
export type FixStep = z.infer<typeof FixStepSchema>;
