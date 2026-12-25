/**
 * Graph client interfaces shared by every storage backend.
 */

import type { SystemMap } from '../parts.js';
import type { Entity, GraphClient, Relationship, RelationType } from '@recurrsive/core';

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

/** The entities a person's or an agent's word for one could mean: one when it names it, several when it could be any of them, none when it names nothing. */
export interface Named {
  /** The entity, when the word names exactly one. */
  entity: Entity | null;
  /** Those it could mean when there are several, the first ten. */
  candidates: Entity[];
  /** Whether it could mean more than those. */
  more: boolean;
}

/** Which way a relationship is read from an entity: `out` from it, `in` to it. */
export type ConnectionDirection = 'out' | 'in';

/** Which of an entity's connections to read, and how many of each kind. */
export interface ConnectionOptions {
  /** Only relationships from the entity (`out`) or to it (`in`). Default: both, apart. */
  direction?: ConnectionDirection;
  /** Only relationships of this type. Default: every type, apart. */
  type?: RelationType;
  /** At most this many of each kind (default 20); 0 counts them only. */
  limit?: number;
  /** Skip this many of each kind first. Default: none. */
  offset?: number;
}

/**
 * The relationships that say one entity depends on another: a package or a
 * service it needs, a file it imports, a model it calls. What "depends on"
 * and "what depends on it" mean on every surface (an entity's reach, the
 * order entities are listed in). `contains` is where a thing lies, not what
 * it needs; calls between functions are not extracted.
 */
export const DEPENDENCE: readonly RelationType[] = ['depends_on', 'imports', 'uses_model'];

/** An entity as a listing gives it: with how many entities depend on it directly. */
export type ListedEntity = Entity & { dependents: number };

/** An entity's connections of one kind: the relationships of one type, one way. */
export interface ConnectionGroup {
  direction: ConnectionDirection;
  type: RelationType;
  /** What they are in words, said from the entity: `Imports`, `Imported by`. */
  label: string;
  /** How many there are in all. */
  total: number;
  /** Those asked for, by the qualified name of the entity at the other end. */
  connections: Array<{ relationship: Relationship; entity: Entity }>;
}

/** What to follow from an entity, and how far. */
export interface ReachOptions {
  /** From source to target (`out`), from target to source (`in`), or both ways (the default). */
  direction?: ConnectionDirection | 'both';
  /** Only relationships of these types. Default: every type. */
  types?: readonly RelationType[];
  /** Relationships to follow at most. Default: as far as they lead. */
  depth?: number;
  /** The most entities to return: the nearest ones, and among those equally far, by id. Default: all. */
  limit?: number;
}

/** The entities within reach of one, each once. */
export interface Reach {
  /** Nearest first (by distance, then qualified name), the starting entity included. */
  entities: Entity[];
  /** Each returned entity's distance from the starting one, in relationships (the shortest). */
  hops: Record<string, number>;
  /** The entity each was reached from: followed back, the shortest chain to the starting one. */
  via: Record<string, string>;
  /** Whether `limit` left entities out. */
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
   * The entity a word names: its id, its qualified name (a file's path), the
   * first characters of its id as tables show them, or its name or the end of
   * its path when only one has it. The first of these that finds anything
   * answers; several found are candidates, never one of them picked.
   */
  named(word: string): Promise<Named>;

  /**
   * An entity's own relationships, a kind at a time (one type, one way): how
   * many there are of each, and a page of them, each with the entity at its
   * other end. In the order of the vocabulary, from the entity before to it.
   */
  connections(entityId: string, options?: ConnectionOptions): Promise<ConnectionGroup[]>;

  /**
   * The parts the system is made of and which imports which ({@link mapOf}):
   * of the whole project, or of one folder of it.
   */
  map(within?: string | null): Promise<SystemMap>;

  /**
   * The entities within reach of one, following relationships of some types
   * one way or both, each visited once at its shortest distance, whatever the
   * number of ways that lead to it.
   */
  reach(entityId: string, options?: ReachOptions): Promise<Reach>;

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
   * order on every run: a name or a qualified name (a file's path) that is
   * the query, a path that ends with it, then more of the terms in the name,
   * a name that begins with the first term, the shorter name.
   *
   * @param query - The terms to look for.
   * @param options - Only entities of `type`; at most `limit` (default 50).
   */
  searchEntities(
    query: string,
    options?: { type?: string; limit?: number },
  ): Promise<Entity[]>;

  /**
   * The graph's entities as a person reads a list of them, optionally of one
   * type: a page of them (`limit`, `offset`; all of them without a limit),
   * what the most depends on first, each with how many entities depend on it
   * directly ({@link DEPENDENCE}), then by type and as they were stored; and
   * how many there are in all. Two queries, however many entities the graph
   * holds.
   */
  listEntities(options?: GraphListOptions): Promise<{ data: ListedEntity[]; total: number }>;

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
