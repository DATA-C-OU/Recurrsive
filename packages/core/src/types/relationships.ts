import { z } from 'zod';

/**
 * All relationship (edge) types in the Recurrsive knowledge graph.
 *
 * Relationships connect two entities and carry semantic meaning about
 * the nature of the connection.
 */
export const RelationTypeSchema = z.enum([
  // Code relationships
  'contains',
  'imports',
  'exports',
  'calls',
  'implements',
  'extends',
  'overrides',
  'references',
  'instantiates',
  // AI relationships
  'uses_model',
  'uses_tool',
  'has_prompt',
  'invokes_agent',
  'retrieves_from',
  'embeds_with',
  'evaluates_with',
  // Data relationships
  'queries_table',
  'writes_to',
  'reads_from',
  'migrates',
  // Infrastructure relationships
  'depends_on',
  'deploys_to',
  'routes_to',
  'caches',
  'load_balances',
  'scales_with',
  // Organizational relationships
  'owns',
  'maintains',
  'reviews',
  // Flow relationships
  'triggers',
  'produces',
  'consumes',
  'transforms',
  'monitors',
  'alerts_on',
  // Evolution relationships
  'supersedes',
  'conflicts_with',
  'enables',
  'blocks',
  // Testing & validation relationships
  'tests',
  'validates',
  'authenticates',
  'rate_limits',
]);

/** Discriminated union of all relationship type string literals. */
export type RelationType = z.infer<typeof RelationTypeSchema>;

/** Each type of relationship in words: as its source has it ("Imports"), and as its target does ("Imported by"). */
const RELATION_WORDS: Readonly<Record<RelationType, readonly [fromSource: string, fromTarget: string]>> = {
  contains: ['Contains', 'Contained in'],
  imports: ['Imports', 'Imported by'],
  exports: ['Exports', 'Exported by'],
  calls: ['Calls', 'Called by'],
  implements: ['Implements', 'Implemented by'],
  extends: ['Extends', 'Extended by'],
  overrides: ['Overrides', 'Overridden by'],
  references: ['References', 'Referenced by'],
  instantiates: ['Instantiates', 'Instantiated by'],
  uses_model: ['Uses the model', 'Model used by'],
  uses_tool: ['Uses the tool', 'Tool used by'],
  has_prompt: ['Has the prompt', 'Prompt of'],
  invokes_agent: ['Invokes the agent', 'Agent invoked by'],
  retrieves_from: ['Retrieves from', 'Retrieval source of'],
  embeds_with: ['Embeds with', 'Embedding used by'],
  evaluates_with: ['Evaluates with', 'Evaluation used by'],
  queries_table: ['Queries the table', 'Table queried by'],
  writes_to: ['Writes to', 'Written by'],
  reads_from: ['Reads from', 'Read by'],
  migrates: ['Migrates', 'Migrated by'],
  depends_on: ['Depends on', 'Depended on by'],
  deploys_to: ['Deploys to', 'Deployment target of'],
  routes_to: ['Routes to', 'Route target of'],
  caches: ['Caches', 'Cached by'],
  load_balances: ['Load-balances', 'Load-balanced by'],
  scales_with: ['Scales with', 'Scaling basis of'],
  owns: ['Owns', 'Owned by'],
  maintains: ['Maintains', 'Maintained by'],
  reviews: ['Reviews', 'Reviewed by'],
  triggers: ['Triggers', 'Triggered by'],
  produces: ['Produces', 'Produced by'],
  consumes: ['Consumes', 'Consumed by'],
  transforms: ['Transforms', 'Transformed by'],
  monitors: ['Monitors', 'Monitored by'],
  alerts_on: ['Alerts on', 'Alerts raised by'],
  supersedes: ['Supersedes', 'Superseded by'],
  conflicts_with: ['Conflicts with', 'Conflicts with'],
  enables: ['Enables', 'Enabled by'],
  blocks: ['Blocks', 'Blocked by'],
  tests: ['Tests', 'Tested by'],
  validates: ['Validates', 'Validated by'],
  authenticates: ['Authenticates', 'Authenticated by'],
  rate_limits: ['Rate-limits', 'Rate-limited by'],
};

/**
 * What an entity's relationships of a type are, said from that entity:
 * `out` when it is their source ("Imports"), `in` when it is their target
 * ("Imported by"). How every surface names them.
 */
export function relationWords(type: RelationType, direction: 'out' | 'in'): string {
  return RELATION_WORDS[type][direction === 'out' ? 0 : 1];
}

/**
 * A directed edge in the Recurrsive knowledge graph.
 *
 * Every relationship connects a `source_id` entity to a `target_id`
 * entity, carries a confidence score (0–1), and records which
 * collector or analyzer produced it.
 */
export const RelationshipSchema = z.object({
  /** Globally unique identifier (UUID v4). */
  id: z.uuid(),
  /** Semantic type of this relationship. */
  type: RelationTypeSchema,
  /** UUID of the source (origin) entity. */
  source_id: z.uuid(),
  /** UUID of the target (destination) entity. */
  target_id: z.uuid(),
  /** Arbitrary key-value properties. */
  properties: z.record(z.string(), z.unknown()),
  /** Confidence score between 0 (no confidence) and 1 (certain). */
  confidence: z.number().min(0).max(1).default(1),
  /** Identifier of the collector/analyzer that produced this relationship. */
  source: z.string(),
  /** ISO-8601 creation timestamp. */
  created_at: z.iso.datetime(),
  /** ISO-8601 last-update timestamp. */
  updated_at: z.iso.datetime(),
});

/** Inferred TypeScript type for {@link RelationshipSchema}. */
export type Relationship = z.infer<typeof RelationshipSchema>;
