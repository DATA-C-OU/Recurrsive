/**
 * Graph client interfaces shared by every storage backend.
 */

import type { Entity, GraphClient, Relationship } from '@recurrsive/core';

/** Summary statistics for the knowledge graph. */
export interface GraphStats {
  /** Number of entities grouped by type. */
  entityCountsByType: Record<string, number>;
  /** Total entity count. */
  totalEntities: number;
  /** Number of relationships grouped by type. */
  relationshipCountsByType: Record<string, number>;
  /** Total relationship count. */
  totalRelationships: number;
}

/** How much of a neighbourhood to return. */
export interface NeighborOptions {
  /** The most entities to return, nearest first (by distance, then id); relationships between them at most ten times as many. Default: all. */
  limit?: number;
}

/** The entities within some hops of one, and the relationships between them. */
export interface Neighborhood {
  /** Nearest first (by distance, then id), the starting entity included. */
  entities: Entity[];
  relationships: Relationship[];
  /** Each returned entity's distance from the starting one, in hops (the shortest). */
  hops: Record<string, number>;
  /** Whether `limit` left entities or relationships out. */
  truncated: boolean;
}

// ---------------------------------------------------------------------------
// Extended Graph Client Interface
// ---------------------------------------------------------------------------

/**
 * Extended graph client that adds mutation and lifecycle methods on top
 * of the read-only {@link GraphClient} from `@recurrsive/core`.
 */
export interface ExtendedGraphClient extends GraphClient {
  /**
   * The entities within `depth` hops of one (relationships followed both
   * ways), each visited once, and the relationships between them.
   */
  getNeighbors(entityId: string, depth?: number, options?: NeighborOptions): Promise<Neighborhood>;

  /**
   * Upsert entities and relationships in one transaction: all are written,
   * or none.
   */
  upsertMany(entities: readonly Entity[], relationships: readonly Relationship[]): Promise<{ entities: number; relationships: number }>;

  /**
   * Create or update an entity (upsert by ID).
   * @param entity - The entity to upsert.
   * @returns The upserted entity.
   */
  upsertEntity(entity: Entity): Promise<Entity>;

  /**
   * Create or update a relationship (upsert by ID).
   * @param relationship - The relationship to upsert.
   * @returns The upserted relationship.
   */
  upsertRelationship(relationship: Relationship): Promise<Relationship>;

  /**
   * Delete an entity and all of its relationships.
   * @param id - UUID of the entity to remove.
   * @returns `true` if the entity was found and deleted.
   */
  deleteEntity(id: string): Promise<boolean>;

  /**
   * Delete a single relationship.
   * @param id - UUID of the relationship to remove.
   * @returns `true` if the relationship was found and deleted.
   */
  deleteRelationship(id: string): Promise<boolean>;

  /**
   * Return aggregate statistics about the graph.
   * @returns Graph statistics.
   */
  getStats(): Promise<GraphStats>;

  /**
   * Make the graph contain exactly this snapshot for `source`: upsert every
   * entity and relationship, then delete entities/relationships of that
   * source that are no longer present, in one transaction. How every surface
   * stores an analysis: the graph holds what the code holds now, never what it
   * held in an earlier run.
   */
  syncSnapshot(source: string, entities: Entity[], relationships: Relationship[]): Promise<{ upserted: number; removed: number }>;

  /**
   * Close all connections and release resources.
   */
  dispose(): Promise<void>;

  /**
   * Delete all entities and relationships from the graph.
   * Used to reset the graph before a fresh analysis run.
   */
  clearAll(): Promise<void>;

  /**
   * Entities whose name, qualified name or description contains a term of
   * the query (terms separated by spaces), wherever in it and whatever its
   * case: `analysis` finds `runAnalysis`. The closest first, in the same
   * order on every run: a name that is the query, then more of the terms in
   * the name, a name that begins with the first term, the shorter name.
   *
   * @param query - The terms to look for.
   * @param options - Only entities of `type`; at most `limit` (default 50).
   */
  searchEntities(
    query: string,
    options?: { type?: string; limit?: number },
  ): Promise<Entity[]>;

  /**
   * The graph's entities, optionally of one type: a page of them (`limit`,
   * `offset`; all of them without a limit) in a stable order (by type, then
   * as they were stored), and how many there are in all. Two queries,
   * however many entities the graph holds.
   */
  listEntities(options?: GraphListOptions): Promise<{ data: Entity[]; total: number }>;

  /**
   * The graph's relationships, optionally of one type: a page of them
   * (`limit`, `offset`; all of them without a limit) in a stable order (as
   * they were stored), and how many there are in all. Two queries, however
   * many entities the graph holds.
   */
  listRelationships(options?: GraphListOptions): Promise<{ data: Relationship[]; total: number }>;
}

/** Which entities or relationships to list. */
export interface GraphListOptions {
  /** Only those of this type (an entity type such as `function`, a relationship type such as `imports`). */
  type?: string;
  /** At most this many. Default: all. */
  limit?: number;
  /** Skip this many first. Default: none. */
  offset?: number;
}
