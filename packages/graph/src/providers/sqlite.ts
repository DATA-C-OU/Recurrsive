/**
 * @module providers/sqlite
 *
 * SQLite implementation of the graph client for local / CLI usage.
 *
 * Uses `better-sqlite3` for synchronous, embedded operation. Graph
 * traversal is implemented via recursive CTEs. All async methods are
 * thin wrappers over synchronous calls to conform to the
 * {@link GraphClient} interface.
 *
 * @packageDocumentation
 */

import Database from 'better-sqlite3';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import type { Entity, EntityType, Relationship } from '@recurrsive/core';
import { GraphError, plural } from '@recurrsive/core';
// GraphClient interface is implemented via ExtendedGraphClient
import type { ExtendedGraphClient, GraphStats, Neighborhood, NeighborOptions } from './types.js';
import { migrate } from '../migrations/001_initial_schema.js';

// ---------------------------------------------------------------------------
// Configuration
// ---------------------------------------------------------------------------

/** Configuration for the SQLite graph provider. */
export interface SqliteConfig {
  /** File path for the SQLite database (use `:memory:` for in-memory). */
  path: string;
  /** Enable WAL mode for concurrent reads (default `true`). */
  walMode?: boolean;
}

// ---------------------------------------------------------------------------
// Row → Domain Mapping Helpers
// ---------------------------------------------------------------------------

/**
 * Convert a raw SQLite row into a Recurrsive Entity.
 *
 * @param row - Raw row from the entities table.
 * @returns Entity object.
 */
function rowToEntity(row: Record<string, unknown>): Entity {
  return {
    id: String(row['id']),
    type: String(row['type']) as EntityType,
    name: String(row['name']),
    qualified_name: String(row['qualified_name']),
    description: row['description'] !== null ? String(row['description']) : undefined,
    source: String(row['source']),
    source_location: row['source_location'] !== null
      ? JSON.parse(String(row['source_location']))
      : undefined,
    properties: row['properties'] !== null
      ? JSON.parse(String(row['properties']))
      : {},
    tags: row['tags'] !== null
      ? JSON.parse(String(row['tags']))
      : [],
    created_at: String(row['created_at']),
    updated_at: String(row['updated_at']),
    last_seen_at: String(row['last_seen_at']),
  };
}

/**
 * Convert a raw SQLite row into a Recurrsive Relationship.
 *
 * @param row - Raw row from the relationships table.
 * @returns Relationship object.
 */
function rowToRelationship(row: Record<string, unknown>): Relationship {
  return {
    id: String(row['id']),
    type: String(row['type']) as Relationship['type'],
    source_id: String(row['source_id']),
    target_id: String(row['target_id']),
    properties: row['properties'] !== null
      ? JSON.parse(String(row['properties']))
      : {},
    confidence: typeof row['confidence'] === 'number' ? row['confidence'] : 1,
    source: String(row['source']),
    created_at: String(row['created_at']),
    updated_at: String(row['updated_at']),
  };
}

// ---------------------------------------------------------------------------
// SQLite Provider Implementation
// ---------------------------------------------------------------------------

/**
 * SQLite implementation of {@link ExtendedGraphClient}.
 *
 * All methods are synchronous under the hood via `better-sqlite3` but
 * wrapped in `async` to satisfy the {@link GraphClient} contract.
 */
export class SqliteGraphClient implements ExtendedGraphClient {
  private db: Database.Database | null = null;
  private readonly dbPath: string;
  private readonly walMode: boolean;

  /**
   * @param config - SQLite configuration.
   */
  constructor(config: SqliteConfig) {
    this.dbPath = config.path;
    this.walMode = config.walMode ?? true;
  }

  // ── Internal Helpers ────────────────────────────────────────────────

  /**
   * Get the underlying database handle, opening the connection if
   * needed.
   *
   * @returns better-sqlite3 Database instance.
   * @throws {GraphError} If the database cannot be opened.
   */
  private getDb(): Database.Database {
    if (this.db) return this.db;
    try {
      if (this.dbPath !== ':memory:') mkdirSync(dirname(this.dbPath), { recursive: true });
      this.db = new Database(this.dbPath);
      if (this.walMode) {
        this.db.pragma('journal_mode = WAL');
      }
      this.db.pragma('foreign_keys = ON');
      return this.db;
    } catch (error) {
      throw new GraphError(
        `Failed to open SQLite database at "${this.dbPath}"`,
        'CONNECTION_FAILED',
        error,
      );
    }
  }

  // ── Lifecycle ───────────────────────────────────────────────────────

  /**
   * Initialize the database schema via migration.
   *
   * @throws {GraphError} If migration fails.
   */
  async initialize(): Promise<void> {
    try {
      const db = this.getDb();
      await migrate(
        (sql) => { db.exec(sql); },
        'sqlite',
      );
    } catch (error) {
      if (error instanceof GraphError) throw error;
      throw new GraphError(
        'Failed to initialize SQLite graph schema',
        'INIT_FAILED',
        error,
      );
    }
  }

  // ── GraphClient (read) Interface ────────────────────────────────────

  /**
   * Retrieve a single entity by ID.
   *
   * @param id - UUID of the entity.
   * @returns The entity, or `null` if not found.
   * @throws {GraphError} If the query fails.
   */
  async getEntity(id: string): Promise<Entity | null> {
    try {
      const db = this.getDb();
      const row = db.prepare('SELECT * FROM entities WHERE id = ?').get(id) as
        | Record<string, unknown>
        | undefined;
      if (!row) return null;
      return rowToEntity(row);
    } catch (error) {
      throw new GraphError(
        `Failed to get entity "${id}"`,
        'QUERY_FAILED',
        error,
      );
    }
  }

  /**
   * List entities of a given type.
   *
   * @param type - The entity type to query.
   * @returns Its entities.
   * @throws {GraphError} If the query fails.
   */
  async getEntities(type: EntityType): Promise<Entity[]> {
    try {
      const db = this.getDb();
      const rows = db.prepare('SELECT * FROM entities WHERE type = ?').all(type) as Record<string, unknown>[];
      return rows.map(rowToEntity);
    } catch (error) {
      throw new GraphError(
        `Failed to get entities of type "${type}"`,
        'QUERY_FAILED',
        error,
      );
    }
  }

  /**
   * Get all relationships connected to an entity.
   *
   * @param entityId - UUID of the entity.
   * @param direction - Edge direction filter (default: `'both'`).
   * @returns Matching relationships.
   * @throws {GraphError} If the query fails.
   */
  async getRelationships(
    entityId: string,
    direction: 'in' | 'out' | 'both' = 'both',
  ): Promise<Relationship[]> {
    try {
      const db = this.getDb();
      let sql: string;
      let params: unknown[];

      switch (direction) {
        case 'out':
          sql = 'SELECT * FROM relationships WHERE source_id = ?';
          params = [entityId];
          break;
        case 'in':
          sql = 'SELECT * FROM relationships WHERE target_id = ?';
          params = [entityId];
          break;
        case 'both':
        default:
          sql = 'SELECT * FROM relationships WHERE source_id = ? OR target_id = ?';
          params = [entityId, entityId];
          break;
      }

      const rows = db.prepare(sql).all(...params) as Record<string, unknown>[];
      return rows.map(rowToRelationship);
    } catch (error) {
      throw new GraphError(
        `Failed to get relationships for entity "${entityId}"`,
        'QUERY_FAILED',
        error,
      );
    }
  }

  /**
   * Execute a raw SQL query.
   *
   * @param sqlQuery - SQL query string.
   * @param params - Positional values for `?` placeholders (array) or named
   *   values for `$name` placeholders (record; keys with or without `$`).
   * @returns Array of result rows (or `{ changes, lastInsertRowid }` for writes).
   * @throws {GraphError} If the query fails.
   */
  async query(sqlQuery: string, params?: readonly unknown[] | Record<string, unknown>): Promise<unknown[]> {
    try {
      const db = this.getDb();
      const bindParams: unknown[] = Array.isArray(params)
        ? [...params]
        : params
          ? [Object.fromEntries(Object.entries(params).map(([k, v]) => [k.replace(/^[$:@]/, ''), v]))]
          : [];

      // Detect if it's a read (SELECT) or write statement
      const trimmed = sqlQuery.trim().toUpperCase();
      if (trimmed.startsWith('SELECT') || trimmed.startsWith('WITH')) {
        return db.prepare(sqlQuery).all(...bindParams) as unknown[];
      }

      // For mutations, run and return info
      const result = db.prepare(sqlQuery).run(...bindParams);
      return [{ changes: result.changes, lastInsertRowid: result.lastInsertRowid }];
    } catch (error) {
      throw new GraphError(
        'SQL query failed',
        'QUERY_FAILED',
        error,
      );
    }
  }

  /**
   * The entities within `depth` hops of an entity (relationships followed
   * both ways), each with its distance, and the relationships between them.
   *
   * Each entity is visited once per distance at most: the recursive CTE
   * keeps distinct (entity, distance) pairs (`UNION`, not `UNION ALL`), so
   * its work grows with the relationships within reach times the depth,
   * never with the number of paths (which grows exponentially in a dense
   * graph, and better-sqlite3 runs on the caller's thread). An entity's
   * distance is the shortest. With `limit`, the nearest `limit` entities are
   * kept (by distance, then id) with at most `limit × 10` relationships
   * between them (by id), and `truncated` says whether anything was left out.
   *
   * @param entityId - Starting entity UUID.
   * @param depth - Maximum traversal depth (default: `1`).
   * @param options - `limit`: the most entities to return (default: all).
   * @returns Subgraph of entities and relationships, with each entity's distance.
   * @throws {GraphError} If the query fails.
   */
  async getNeighbors(
    entityId: string,
    depth: number = 1,
    options: NeighborOptions = {},
  ): Promise<Neighborhood> {
    try {
      const db = this.getDb();
      const limit = options.limit !== undefined && options.limit > 0 ? Math.floor(options.limit) : -1;

      const reachSql = `
        WITH RECURSIVE reach(entity_id, hops) AS (
          SELECT ?, 0
          UNION
          SELECT r.target_id, reach.hops + 1 FROM reach JOIN relationships r ON r.source_id = reach.entity_id WHERE reach.hops < ?
          UNION
          SELECT r.source_id, reach.hops + 1 FROM reach JOIN relationships r ON r.target_id = reach.entity_id WHERE reach.hops < ?
        )
        SELECT entity_id, MIN(hops) AS hops FROM reach GROUP BY entity_id ORDER BY hops, entity_id LIMIT ?
      `;
      // One more than the limit, to tell "exactly the limit" from "more than it"
      const rows = db.prepare(reachSql).all(entityId, depth, depth, limit < 0 ? -1 : limit + 1) as Array<{ entity_id: string; hops: number }>;
      const truncatedEntities = limit >= 0 && rows.length > limit;
      const hops: Record<string, number> = {};
      for (const r of truncatedEntities ? rows.slice(0, limit) : rows) hops[String(r.entity_id)] = Number(r.hops);
      const entityIds = Object.keys(hops);

      // The ids go through a temporary table: thousands of them would pass SQLite's limit on variables
      db.exec('CREATE TEMP TABLE IF NOT EXISTS neighborhood_ids (id TEXT PRIMARY KEY)');
      const maxRelationships = limit >= 0 ? limit * 10 : -1;
      const found = db.transaction(() => {
        db.exec('DELETE FROM neighborhood_ids');
        const add = db.prepare('INSERT OR IGNORE INTO neighborhood_ids (id) VALUES (?)');
        for (const id of entityIds) add.run(id);
        const entityRows = db.prepare('SELECT * FROM entities WHERE id IN (SELECT id FROM neighborhood_ids)').all() as Record<string, unknown>[];
        const relRows = db.prepare(`
          SELECT * FROM relationships
          WHERE source_id IN (SELECT id FROM neighborhood_ids) AND target_id IN (SELECT id FROM neighborhood_ids)
          ORDER BY id LIMIT ?
        `).all(maxRelationships < 0 ? -1 : maxRelationships + 1) as Record<string, unknown>[];
        db.exec('DELETE FROM neighborhood_ids');
        return { entityRows, relRows };
      })();

      const truncatedRelationships = maxRelationships >= 0 && found.relRows.length > maxRelationships;
      const entities = found.entityRows.map(rowToEntity).sort((a, b) => (hops[a.id]! - hops[b.id]!) || a.id.localeCompare(b.id));
      const relationships = (truncatedRelationships ? found.relRows.slice(0, maxRelationships) : found.relRows).map(rowToRelationship);
      // Distances of the entities that exist (a starting id that names none has none)
      const known: Record<string, number> = {};
      for (const e of entities) known[e.id] = hops[e.id]!;
      return { entities, relationships, hops: known, truncated: truncatedEntities || truncatedRelationships };
    } catch (error) {
      throw new GraphError(
        `Failed to get neighbors for entity "${entityId}"`,
        'QUERY_FAILED',
        error,
      );
    }
  }

  // ── Extended (Mutation) Methods ─────────────────────────────────────

  /** Upsert every entity, then every relationship (call inside a transaction). */
  private writeAll(db: Database.Database, entities: readonly Entity[], relationships: readonly Relationship[]): void {
    const upsertE = db.prepare(`
      INSERT INTO entities (id, type, name, qualified_name, description, source, source_location, properties, tags, created_at, updated_at, last_seen_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET type = excluded.type, name = excluded.name, qualified_name = excluded.qualified_name,
        description = excluded.description, source = excluded.source, source_location = excluded.source_location,
        properties = excluded.properties, tags = excluded.tags, updated_at = excluded.updated_at, last_seen_at = excluded.last_seen_at`);
    const upsertR = db.prepare(`
      INSERT INTO relationships (id, type, source_id, target_id, properties, confidence, source, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET type = excluded.type, source_id = excluded.source_id, target_id = excluded.target_id,
        properties = excluded.properties, confidence = excluded.confidence, source = excluded.source, updated_at = excluded.updated_at`);
    for (const e of entities) {
      upsertE.run(e.id, e.type, e.name, e.qualified_name, e.description ?? null, e.source,
        e.source_location != null ? JSON.stringify(e.source_location) : null, JSON.stringify(e.properties),
        JSON.stringify(e.tags), e.created_at, e.updated_at, e.last_seen_at);
    }
    for (const r of relationships) {
      upsertR.run(r.id, r.type, r.source_id, r.target_id, JSON.stringify(r.properties), r.confidence, r.source, r.created_at, r.updated_at);
    }
  }

  /**
   * Upsert entities and relationships in one transaction: all of them are
   * written, or (on any failure) none.
   */
  async upsertMany(entities: readonly Entity[], relationships: readonly Relationship[]): Promise<{ entities: number; relationships: number }> {
    const db = this.getDb();
    try {
      db.transaction(() => this.writeAll(db, entities, relationships))();
      return { entities: entities.length, relationships: relationships.length };
    } catch (error) {
      throw new GraphError(`Failed to upsert ${plural(entities.length, 'entity', 'entities')} and ${plural(relationships.length, 'relationship')}`, 'MUTATION_FAILED', error);
    }
  }

  async syncSnapshot(source: string, entities: Entity[], relationships: Relationship[]): Promise<{ upserted: number; removed: number }> {
    const db = this.getDb();
    try {
      return db.transaction(() => {
        this.writeAll(db, entities, relationships);
        db.exec('CREATE TEMP TABLE IF NOT EXISTS keep_ids (id TEXT PRIMARY KEY)');
        db.exec('DELETE FROM keep_ids');
        const keep = db.prepare('INSERT OR IGNORE INTO keep_ids (id) VALUES (?)');
        for (const e of entities) keep.run(e.id);
        for (const r of relationships) keep.run(r.id);
        const relRemoved = db.prepare('DELETE FROM relationships WHERE source = ? AND id NOT IN (SELECT id FROM keep_ids)').run(source).changes;
        const stale = db.prepare('SELECT id FROM entities WHERE source = ? AND id NOT IN (SELECT id FROM keep_ids)').all(source) as Array<{ id: string }>;
        const delRels = db.prepare('DELETE FROM relationships WHERE source_id = ? OR target_id = ?');
        const delEnt = db.prepare('DELETE FROM entities WHERE id = ?');
        for (const { id } of stale) {
          delRels.run(id, id);
          delEnt.run(id);
        }
        db.exec('DELETE FROM keep_ids');
        return { upserted: entities.length + relationships.length, removed: Number(relRemoved) + stale.length };
      })();
    } catch (error) {
      throw new GraphError(`Failed to sync graph snapshot for "${source}"`, 'MUTATION_FAILED', error);
    }
  }

  /**
   * Create or update an entity (idempotent upsert by ID).
   *
   * @param entity - The entity to upsert.
   * @returns The upserted entity.
   * @throws {GraphError} If the upsert fails.
   */
  async upsertEntity(entity: Entity): Promise<Entity> {
    try {
      const db = this.getDb();
      const sql = `
        INSERT INTO entities (id, type, name, qualified_name, description, source, source_location, properties, tags, created_at, updated_at, last_seen_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(id) DO UPDATE SET
          type = excluded.type,
          name = excluded.name,
          qualified_name = excluded.qualified_name,
          description = excluded.description,
          source = excluded.source,
          source_location = excluded.source_location,
          properties = excluded.properties,
          tags = excluded.tags,
          updated_at = excluded.updated_at,
          last_seen_at = excluded.last_seen_at
      `;

      db.prepare(sql).run(
        entity.id,
        entity.type,
        entity.name,
        entity.qualified_name,
        entity.description ?? null,
        entity.source,
        entity.source_location != null ? JSON.stringify(entity.source_location) : null,
        JSON.stringify(entity.properties),
        JSON.stringify(entity.tags),
        entity.created_at,
        entity.updated_at,
        entity.last_seen_at,
      );

      return entity;
    } catch (error) {
      throw new GraphError(
        `Failed to upsert entity "${entity.id}"`,
        'MUTATION_FAILED',
        error,
      );
    }
  }

  /**
   * Create or update a relationship (idempotent upsert by ID).
   *
   * @param relationship - The relationship to upsert.
   * @returns The upserted relationship.
   * @throws {GraphError} If the upsert fails.
   */
  async upsertRelationship(relationship: Relationship): Promise<Relationship> {
    try {
      const db = this.getDb();
      const sql = `
        INSERT INTO relationships (id, type, source_id, target_id, properties, confidence, source, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(id) DO UPDATE SET
          type = excluded.type,
          source_id = excluded.source_id,
          target_id = excluded.target_id,
          properties = excluded.properties,
          confidence = excluded.confidence,
          source = excluded.source,
          updated_at = excluded.updated_at
      `;

      db.prepare(sql).run(
        relationship.id,
        relationship.type,
        relationship.source_id,
        relationship.target_id,
        JSON.stringify(relationship.properties),
        relationship.confidence,
        relationship.source,
        relationship.created_at,
        relationship.updated_at,
      );

      return relationship;
    } catch (error) {
      throw new GraphError(
        `Failed to upsert relationship "${relationship.id}"`,
        'MUTATION_FAILED',
        error,
      );
    }
  }

  /**
   * Delete an entity and all of its relationships (cascading via
   * foreign keys).
   *
   * @param id - UUID of the entity to remove.
   * @returns `true` if the entity was found and deleted.
   * @throws {GraphError} If the deletion fails.
   */
  async deleteEntity(id: string): Promise<boolean> {
    try {
      const db = this.getDb();

      // Delete relationships explicitly to be safe in case foreign keys are off
      db.prepare('DELETE FROM relationships WHERE source_id = ? OR target_id = ?').run(id, id);

      const result = db.prepare('DELETE FROM entities WHERE id = ?').run(id);
      return result.changes > 0;
    } catch (error) {
      throw new GraphError(
        `Failed to delete entity "${id}"`,
        'MUTATION_FAILED',
        error,
      );
    }
  }

  /**
   * Delete a single relationship.
   *
   * @param id - UUID of the relationship to remove.
   * @returns `true` if the relationship was found and deleted.
   * @throws {GraphError} If the deletion fails.
   */
  async deleteRelationship(id: string): Promise<boolean> {
    try {
      const db = this.getDb();
      const result = db.prepare('DELETE FROM relationships WHERE id = ?').run(id);
      return result.changes > 0;
    } catch (error) {
      throw new GraphError(
        `Failed to delete relationship "${id}"`,
        'MUTATION_FAILED',
        error,
      );
    }
  }

  /**
   * Return aggregate statistics about the graph.
   *
   * @returns Graph statistics with entity and relationship counts by type.
   * @throws {GraphError} If the stats query fails.
   */
  async getStats(): Promise<GraphStats> {
    try {
      const db = this.getDb();

      // Entity counts by type
      const entityRows = db.prepare(
        'SELECT type, COUNT(*) AS cnt FROM entities GROUP BY type',
      ).all() as Record<string, unknown>[];

      const entityCountsByType: Record<string, number> = {};
      let totalEntities = 0;
      for (const row of entityRows) {
        const type = String(row['type']);
        const count = Number(row['cnt']);
        entityCountsByType[type] = count;
        totalEntities += count;
      }

      // Relationship counts by type
      const relRows = db.prepare(
        'SELECT type, COUNT(*) AS cnt FROM relationships GROUP BY type',
      ).all() as Record<string, unknown>[];

      const relationshipCountsByType: Record<string, number> = {};
      let totalRelationships = 0;
      for (const row of relRows) {
        const type = String(row['type']);
        const count = Number(row['cnt']);
        relationshipCountsByType[type] = count;
        totalRelationships += count;
      }

      return {
        entityCountsByType,
        totalEntities,
        relationshipCountsByType,
        totalRelationships,
      };
    } catch (error) {
      throw new GraphError(
        'Failed to gather graph statistics',
        'QUERY_FAILED',
        error,
      );
    }
  }

  /**
   * Full-text search for entities using SQLite FTS5.
   *
   * Searches across entity name, qualified_name, and description
   * using the Porter stemming tokenizer. Results are ranked by
   * relevance (BM25).
   *
   * @param query - The search query string.
   * @param options - Optional search configuration.
   * @returns Matching entities ordered by relevance.
   *
   * @example
   * ```ts
   * const results = await client.searchEntities('auth login');
   * const functions = await client.searchEntities('database', { type: 'function', limit: 10 });
   * ```
   */
  async searchEntities(
    query: string,
    options?: { type?: string; limit?: number },
  ): Promise<Entity[]> {
    if (!this.db) throw new GraphError('Database not initialized', 'NOT_INITIALIZED');

    try {
      const limit = options?.limit ?? 50;
      const ftsQuery = query
        .split(/\s+/)
        .filter(Boolean)
        .map(term => `"${term.replace(/"/g, '""')}"*`)
        .join(' OR ');

      if (!ftsQuery) return [];

      let sql: string;
      let params: (string | number)[];

      if (options?.type) {
        sql = `
          SELECT e.*
          FROM entities_fts fts
          JOIN entities e ON fts.id = e.id
          WHERE entities_fts MATCH ?
            AND fts.type = ?
          ORDER BY rank
          LIMIT ?
        `;
        params = [ftsQuery, options.type, limit];
      } else {
        sql = `
          SELECT e.*
          FROM entities_fts fts
          JOIN entities e ON fts.id = e.id
          WHERE entities_fts MATCH ?
          ORDER BY rank
          LIMIT ?
        `;
        params = [ftsQuery, limit];
      }

      const rows = this.db.prepare(sql).all(...params) as Array<Record<string, unknown>>;

      return rows.map((row) => ({
        id: String(row['id']),
        type: String(row['type']) as EntityType,
        name: String(row['name']),
        qualified_name: String(row['qualified_name']),
        description: row['description'] ? String(row['description']) : undefined,
        source: String(row['source']),
        source_location: row['source_location'] !== null
          ? JSON.parse(String(row['source_location']))
          : undefined,
        properties: JSON.parse(String(row['properties'] ?? '{}')),
        tags: JSON.parse(String(row['tags'] ?? '[]')),
        created_at: String(row['created_at']),
        updated_at: String(row['updated_at']),
        last_seen_at: String(row['last_seen_at']),
      }));
    } catch (error) {
      throw new GraphError(
        'Full-text search failed',
        'QUERY_FAILED',
        error,
      );
    }
  }

  /**
   * Delete all entities and relationships from the graph.
   */
  async clearAll(): Promise<void> {
    const db = this.getDb();
    db.exec('DELETE FROM relationships');
    db.exec('DELETE FROM entities');
  }

  /**
   * Close the database connection and release resources.
   */
  async dispose(): Promise<void> {
    if (this.db) {
      this.db.close();
      this.db = null;
    }
  }
}

/**
 * Create and optionally initialize a new SQLite graph client.
 *
 * @param config - SQLite configuration.
 * @param autoMigrate - If `true`, run schema migrations on creation (default `true`).
 * @returns Initialized {@link SqliteGraphClient}.
 * @throws {GraphError} If opening or migration fails.
 */
export async function createSqliteClient(
  config: SqliteConfig,
  autoMigrate: boolean = true,
): Promise<SqliteGraphClient> {
  const client = new SqliteGraphClient(config);
  if (autoMigrate) {
    await client.initialize();
  }
  return client;
}
