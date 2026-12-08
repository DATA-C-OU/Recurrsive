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
   * Full-text search across entities by name, description, and type.
   * Returns entities ordered by relevance.
   *
   * @param query - Search query string (space-separated terms).
   * @param options - Optional type filter and result limit.
   * @returns Matching entities.
   */
  searchEntities?(
    query: string,
    options?: { type?: string; limit?: number },
  ): Promise<Entity[]>;
}
