/**
 * @module providers/sqlite
 *
 * SQLite implementation of the graph client for local / CLI usage.
 *
 * Uses `better-sqlite3` for synchronous, embedded operation. The graph is
 * walked one distance at a time ({@link nearest}), never path by path. All
 * async methods are thin wrappers over synchronous calls to conform to the
 * {@link GraphClient} interface.
 *
 * @packageDocumentation
 */

import Database from 'better-sqlite3';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import type { Entity, EntityType, Relationship } from '@recurrsive/core';
import { GraphError, plural, inTextOrder, PARSED_LANGUAGES, RelationTypeSchema, relationWords } from '@recurrsive/core';
// GraphClient interface is implemented via ExtendedGraphClient
import type {
  ConnectionGroup, ConnectionOptions, ExtendedGraphClient, GraphListOptions, GraphStats, ListedEntity, Named, Neighborhood, NeighborOptions, Reach, ReachOptions,
} from './types.js';
import { mapOf, type SystemMap } from '../parts.js';
import { migrate } from '../migrations/index.js';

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

/** Terms one search looks for; a longer query is cut to its first ones. */
const MAX_SEARCH_TERMS = 8;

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

/** Connections of each kind returned when no number is asked for. */
export const CONNECTIONS_SHOWN = 20;

/** A kind of connections this large is worth looking for among the names in order before its own are all read and sorted. */
const LARGE_KIND = 1000;

/** The most entities named as what a word could mean. */
const CANDIDATES_SHOWN = 10;

/** The first characters of an id, enough of them that a word is not taken for one by chance. */
const ID_PREFIX = /^[0-9a-f]{8}[0-9a-f-]{0,27}$/i;

/** Where the entities around a starting one are: how far, and which one each was reached from. */
interface Distances {
  hops: Map<string, number>;
  via: Map<string, string>;
  truncated: boolean;
}

/**
 * The entities within reach of one, read one distance at a time from the
 * entities of the one before: each is visited once, at its shortest distance,
 * whatever the number of ways that lead to it. Nearest first, then by id. At
 * most `limit` of them when it is given; `truncated` when there are more.
 */
function nearest(db: Database.Database, from: string, { direction = 'both', types, depth = Infinity, limit }: ReachOptions): Distances {
  const ofTypes = types ? 'AND type IN (SELECT value FROM json_each(@types))' : '';
  const ways = [
    ...(direction !== 'in' ? [`SELECT target_id AS id, source_id AS via FROM relationships WHERE source_id IN (SELECT value FROM json_each(@edge)) ${ofTypes}`] : []),
    ...(direction !== 'out' ? [`SELECT source_id AS id, target_id AS via FROM relationships WHERE target_id IN (SELECT value FROM json_each(@edge)) ${ofTypes}`] : []),
  ];
  const beyond = db.prepare(`
    SELECT id, MIN(via) AS via FROM (${ways.join(' UNION ALL ')})
    WHERE id NOT IN (SELECT value FROM json_each(@seen)) GROUP BY id ORDER BY id LIMIT @room
  `);
  const hops = new Map([[from, 0]]);
  const via = new Map<string, string>();
  let edge = [from];
  for (let distance = 1; distance <= depth && edge.length > 0; distance++) {
    // One more than there is room for, to tell "exactly the limit" from "more than it"
    const room = limit === undefined ? -1 : limit - hops.size + 1;
    const found = beyond.all({
      edge: JSON.stringify(edge), seen: JSON.stringify([...hops.keys()]), room, ...(types ? { types: JSON.stringify(types) } : {}),
    }) as Array<{ id: string; via: string }>;
    const over = found.length === room;
    if (over) found.pop();
    for (const step of found) {
      hops.set(step.id, distance);
      via.set(step.id, step.via);
    }
    if (over) return { hops, via, truncated: true };
    edge = found.map((step) => step.id);
  }
  return { hops, via, truncated: false };
}

/** The entities at these distances that the graph holds, nearest first, then by id. */
function entitiesAt(db: Database.Database, hops: ReadonlyMap<string, number>): Entity[] {
  // The ids go in as one JSON value: thousands of them would pass SQLite's limit on variables
  const rows = db.prepare('SELECT * FROM entities WHERE id IN (SELECT value FROM json_each(?))').all(JSON.stringify([...hops.keys()])) as Record<string, unknown>[];
  return rows.map(rowToEntity).sort((a, b) => (hops.get(a.id)! - hops.get(b.id)!) || inTextOrder(a.id, b.id));
}

/** The distances of the entities that exist (a starting id that names none has none). */
const distancesOf = (entities: readonly Entity[], hops: ReadonlyMap<string, number>): Record<string, number> =>
  Object.fromEntries(entities.map((e) => [e.id, hops.get(e.id)!]));

/** A whole number from what was asked, never below zero. */
const atLeastZero = (asked: number): number => Math.max(0, Math.floor(asked));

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
   * Bring the database's schema up to date: every migration it has not
   * recorded is applied, once, in order.
   *
   * @throws {GraphError} If a migration fails.
   */
  async initialize(): Promise<void> {
    try {
      migrate(this.getDb());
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
   * The entity a word names, as a person or an agent has it: its id, its
   * qualified name (`src/auth.ts`, `src/auth.ts#login`), the first eight or
   * more characters of its id, or its name or the end of its path when only
   * one entity has it. The first of these that finds anything answers; when
   * it finds several, they are the candidates and none is picked.
   *
   * @param word - What the entity is called.
   * @throws {GraphError} If the query fails.
   */
  async named(word: string): Promise<Named> {
    const asked = word.trim();
    if (asked === '') return { entity: null, candidates: [], more: false };
    const exact = await this.getEntity(asked);
    if (exact) return { entity: exact, candidates: [], more: false };
    try {
      const db = this.getDb();
      // One more than is shown, to say when there are more
      const room = CANDIDATES_SHOWN + 1;
      const rows = (where: string, values: readonly string[]): Entity[] =>
        (db.prepare(`SELECT * FROM entities WHERE ${where} ORDER BY qualified_name, id LIMIT ?`).all([...values, room]) as Record<string, unknown>[]).map(rowToEntity);
      // The name of what a path ends with (`lib/auth.ts`, `lib/auth.ts#Session.open`): with it, the names' own index finds the few to compare
      const ends = [asked, asked.split('/').pop()!, asked.split(/[#.]/).pop()!];
      const ways = [
        () => rows('qualified_name = ?', [asked]),
        // As a range of the ids' own index: `g` follows every character an id holds
        () => (ID_PREFIX.test(asked) ? rows('id >= ? AND id < ?', [asked.toLowerCase(), `${asked.toLowerCase()}g`]) : []),
        () => rows(`name IN (?, ?, ?) AND (name = ? OR substr(qualified_name, -length(?) - 1) = '/' || ?)`, [...ends, asked, asked, asked]),
      ];
      for (const way of ways) {
        const found = way();
        if (found.length === 1) return { entity: found[0]!, candidates: [], more: false };
        if (found.length > 1) return { entity: null, candidates: found.slice(0, CANDIDATES_SHOWN), more: found.length > CANDIDATES_SHOWN };
      }
      return { entity: null, candidates: [], more: false };
    } catch (error) {
      if (error instanceof GraphError) throw error;
      throw new GraphError(`Failed to look up "${word}"`, 'QUERY_FAILED', error);
    }
  }

  /**
   * The entities of a type, or every entity of the graph when none is given,
   * in a stable order (by type, then as they were stored).
   *
   * @param type - The entity type to filter by; all types when omitted.
   * @throws {GraphError} If the query fails.
   */
  async getEntities(type?: EntityType): Promise<Entity[]> {
    return this.listRows('entities', 'type, rowid', type === undefined ? {} : { type }).rows.map(rowToEntity);
  }

  /**
   * A page of the graph's entities as a person reads a list of them,
   * optionally of one type: what the most depends on first, each with how
   * many entities depend on it directly (`DEPENDENCE`), then by type and
   * as they were stored; and how many there are in all. The order every
   * surface lists entities in: a system's map begins with what it turns on.
   *
   * The count is kept on each entity as its relationships are written, and
   * an index holds the entities in this order (migration 006): a page costs
   * what it holds, the first as the two-hundred-thousandth.
   *
   * @param options - Type filter, `limit` (default: all) and `offset`.
   * @throws {GraphError} If the query fails.
   */
  async listEntities(options: GraphListOptions = {}): Promise<{ data: ListedEntity[]; total: number }> {
    try {
      const db = this.getDb();
      const ofType = options.type === undefined ? '' : ' WHERE type = ?';
      const type = options.type === undefined ? [] : [options.type];
      const total = (db.prepare(`SELECT COUNT(*) AS n FROM entities${ofType}`).get(...type) as { n: number }).n;
      const limit = options.limit === undefined ? total : Math.max(0, Math.floor(options.limit));
      const offset = Math.max(0, Math.floor(options.offset ?? 0));
      // One walk of an index that holds them in this order (migration 006): the entities passed over are not read
      const rows = db.prepare(`SELECT * FROM entities${ofType} ORDER BY dependents DESC, type, rowid LIMIT ? OFFSET ?`).all(...type, limit, offset) as Record<string, unknown>[];
      return { data: rows.map((row): ListedEntity => ({ ...rowToEntity(row), dependents: Number(row['dependents']) })), total };
    } catch (error) {
      throw new GraphError(options.type === undefined ? 'Failed to list entities' : `Failed to list entities of type "${options.type}"`, 'QUERY_FAILED', error);
    }
  }

  /**
   * A page of the graph's relationships, optionally of one type, in the
   * order they were stored, and how many there are in all.
   *
   * @param options - Type filter, `limit` (default: all) and `offset`.
   * @throws {GraphError} If the query fails.
   */
  async listRelationships(options: GraphListOptions = {}): Promise<{ data: Relationship[]; total: number }> {
    const page = this.listRows('relationships', 'rowid', options);
    return { data: page.rows.map(rowToRelationship), total: page.total };
  }

  /** One page of a table and its count: two queries, however many rows the graph holds. */
  private listRows(table: 'entities' | 'relationships', order: string, options: GraphListOptions): { rows: Record<string, unknown>[]; total: number } {
    try {
      const db = this.getDb();
      const where = options.type === undefined ? '' : ' WHERE type = ?';
      const of = options.type === undefined ? [] : [options.type];
      const total = (db.prepare(`SELECT COUNT(*) AS n FROM ${table}${where}`).get(...of) as { n: number }).n;
      // SQLite reads LIMIT -1 as no limit
      const limit = options.limit === undefined ? -1 : Math.max(0, Math.floor(options.limit));
      const offset = Math.max(0, Math.floor(options.offset ?? 0));
      const rows = db.prepare(`SELECT * FROM ${table}${where} ORDER BY ${order} LIMIT ? OFFSET ?`).all(...of, limit, offset) as Record<string, unknown>[];
      return { rows, total };
    } catch (error) {
      throw new GraphError(
        options.type === undefined ? `Failed to list ${table}` : `Failed to list ${table} of type "${options.type}"`,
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
   * Read one distance at a time, each from the entities of the one before, so
   * an entity is visited once, at its shortest distance. With `limit`, the
   * nearest `limit` entities are kept (by distance, then id) with at most
   * `limit × 10` relationships between them (by id), and `truncated` says
   * whether anything was left out; reading stops where the limit is reached,
   * whatever lies beyond. The driver runs on the caller's thread: on a large
   * graph, reading all that is within reach to keep the nearest few held a
   * server for as long as it took.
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
      const limit = options.limit !== undefined && options.limit > 0 ? Math.floor(options.limit) : undefined;
      const { hops, truncated: truncatedEntities } = nearest(db, entityId, { depth, ...(limit === undefined ? {} : { limit }) });
      const entities = entitiesAt(db, hops);

      const maxRelationships = limit === undefined ? Infinity : limit * 10;
      // `+`: found by their source alone, then held to the targets; by both, SQLite looks up every pair of ids
      const rows = db.prepare(`
        SELECT * FROM relationships
        WHERE source_id IN (SELECT value FROM json_each(@ids)) AND +target_id IN (SELECT value FROM json_each(@ids))
        ORDER BY id LIMIT @most
      `).all({ ids: JSON.stringify([...hops.keys()]), most: maxRelationships === Infinity ? -1 : maxRelationships + 1 }) as Record<string, unknown>[];
      const truncatedRelationships = rows.length > maxRelationships;
      const relationships = (truncatedRelationships ? rows.slice(0, maxRelationships) : rows).map(rowToRelationship);
      return { entities, relationships, hops: distancesOf(entities, hops), truncated: truncatedEntities || truncatedRelationships };
    } catch (error) {
      throw new GraphError(
        `Failed to get neighbors for entity "${entityId}"`,
        'QUERY_FAILED',
        error,
      );
    }
  }

  /**
   * The entities within reach of one, following relationships of some types
   * one way or both, with each one's distance and the entity it was reached
   * from ({@link nearest}).
   *
   * @param entityId - Starting entity UUID.
   * @param options - Which way, which types, how far and how many (default: both ways, every type, all).
   * @throws {GraphError} If the query fails.
   */
  async reach(entityId: string, options: ReachOptions = {}): Promise<Reach> {
    try {
      const db = this.getDb();
      const { hops, via, truncated } = nearest(db, entityId, options);
      const entities = entitiesAt(db, hops).sort((a, b) => (hops.get(a.id)! - hops.get(b.id)!) || inTextOrder(a.qualified_name, b.qualified_name));
      return { entities, hops: distancesOf(entities, hops), via: Object.fromEntries(via), truncated };
    } catch (error) {
      throw new GraphError(`Failed to read what is within reach of entity "${entityId}"`, 'QUERY_FAILED', error);
    }
  }

  /**
   * The parts the system is made of and which imports which: of the product's
   * own source files in the languages whose imports are read.
   *
   * @param within - One folder of the project, by its path. Default: all of it.
   * @throws {GraphError} If the query fails.
   */
  async map(within: string | null = null): Promise<SystemMap> {
    try {
      const db = this.getDb();
      const source = db.prepare(`
        SELECT id, json_extract(properties, '$.path') AS path, json_extract(properties, '$.language') AS language, json_extract(properties, '$.lines') AS lines
        FROM entities WHERE type = 'file' AND json_extract(properties, '$.role') = 'source'
      `).all() as Array<{ id: string; path: string; language: string; lines: number }>;
      const files = source.filter((f) => PARSED_LANGUAGES.has(f.language));
      const packages = (db.prepare(`SELECT name, json_extract(properties, '$.dir') AS dir FROM entities WHERE type = 'module'`).all() as Array<{ name: string; dir: string | null }>)
        .map(({ name, dir }) => ({ name, dir: dir === null || dir === '.' ? '' : dir }));
      const named = new Set(packages.map((p) => p.name));
      const pathOf = new Map(files.map((f) => [f.id, f.path]));
      const imports = (db.prepare(`
        SELECT r.source_id AS source, r.target_id AS target, d.name AS package
        FROM relationships r LEFT JOIN entities d ON d.id = r.target_id AND d.type = 'dependency' WHERE r.type = 'imports'
      `).all() as Array<{ source: string; target: string; package: string | null }>).flatMap(({ source: from, target, package: name }) => {
        const file = pathOf.get(from);
        if (file === undefined) return [];
        if (name !== null) return named.has(name) ? [{ from: file, to: name, package: true }] : [];
        const to = pathOf.get(target);
        return to === undefined ? [] : [{ from: file, to }];
      });
      return mapOf({ files, packages, imports, unread: source.filter((f) => !PARSED_LANGUAGES.has(f.language)).map((f) => f.path) }, within);
    } catch (error) {
      throw new GraphError('Failed to map the parts of the system', 'QUERY_FAILED', error);
    }
  }

  /**
   * An entity's own relationships, a kind at a time: how many there are of
   * each, and a page of them with the entity at each one's other end, by its
   * qualified name.
   *
   * @param entityId - UUID of the entity.
   * @param options - One direction or type only; `limit` (default 20; 0 counts only) and `offset` of each kind.
   * @throws {GraphError} If the query fails.
   */
  async connections(entityId: string, options: ConnectionOptions = {}): Promise<ConnectionGroup[]> {
    try {
      const db = this.getDb();
      const limit = atLeastZero(options.limit ?? CONNECTIONS_SHOWN);
      const offset = atLeastZero(options.offset ?? 0);
      const kinds = db.prepare(`
        SELECT 'out' AS direction, type, COUNT(*) AS total FROM relationships WHERE source_id = @id GROUP BY type
        UNION ALL
        SELECT 'in', type, COUNT(*) FROM relationships WHERE target_id = @id GROUP BY type
      `).all({ id: entityId }) as Array<Pick<ConnectionGroup, 'direction' | 'type' | 'total'>>;
      const order = (kind: Pick<ConnectionGroup, 'direction' | 'type'>): number =>
        RelationTypeSchema.options.indexOf(kind.type) * 2 + (kind.direction === 'in' ? 1 : 0);
      return kinds
        .filter((k) => (options.direction ?? k.direction) === k.direction && (options.type ?? k.type) === k.type)
        .sort((a, b) => order(a) - order(b))
        .map((kind) => ({ ...kind, label: relationWords(kind.type, kind.direction), connections: limit === 0 ? [] : this.connectionPage(db, entityId, kind, limit, offset) }));
    } catch (error) {
      throw new GraphError(`Failed to get the connections of entity "${entityId}"`, 'QUERY_FAILED', error);
    }
  }

  /**
   * A page of one kind of an entity's connections, by the qualified name of
   * the entity at the other end. Which ones it holds is found from the
   * indexes and the names; only their rows are read whole.
   */
  private connectionPage(
    db: Database.Database, entityId: string, kind: Pick<ConnectionGroup, 'direction' | 'type' | 'total'>, limit: number, offset: number,
  ): ConnectionGroup['connections'] {
    const [own, other, index] = kind.direction === 'out' ? ['source_id', 'target_id', 'idx_relationships_from'] : ['target_id', 'source_id', 'idx_relationships_to'];
    const page = { id: entityId, type: kind.type, limit, offset };
    // Every name of the graph in order, keeping those related, as far as a budget goes: a kind that is a large part of the
    // graph has its first pages among the first names. A kind whose names lie together further on is not found this way
    const budget = kind.total * 2;
    const held = kind.total < LARGE_KIND ? 0 : (db.prepare('SELECT MAX(rowid) FROM entities').pluck().get() as number);
    const within = held > 0 && ((offset + limit) * held) / kind.total <= budget;
    const walked = !within ? [] : db.prepare(`
      SELECT entities.id FROM (SELECT id FROM entities ORDER BY qualified_name, id LIMIT @budget) AS entities
      WHERE EXISTS (SELECT 1 FROM relationships INDEXED BY ${index} WHERE ${own} = @id AND type = @type AND ${other} = entities.id)
      LIMIT @limit OFFSET @offset
    `).pluck().all({ ...page, budget }) as string[];
    // Fewer than a page: the budget ran out before it was full, or the kind did. Then its own names are read, and sorted
    const ids = walked.length === limit ? walked : db.prepare(`
      SELECT entities.id FROM relationships JOIN entities ON entities.id = relationships.${other}
      WHERE relationships.${own} = @id AND relationships.type = @type
      ORDER BY entities.qualified_name, entities.id LIMIT @limit OFFSET @offset
    `).pluck().all(page) as string[];
    // Each row as its two tables, whose columns share names
    const rows = db.prepare(`
      SELECT relationships.*, entities.* FROM relationships JOIN entities ON entities.id = relationships.${other}
      WHERE relationships.${own} = @id AND relationships.type = @type AND relationships.${other} IN (SELECT value FROM json_each(@ids))
      ORDER BY entities.qualified_name, entities.id
    `).expand().all({ id: entityId, type: kind.type, ids: JSON.stringify(ids) }) as Array<{ relationships: Record<string, unknown>; entities: Record<string, unknown> }>;
    return rows.map((row) => ({ relationship: rowToRelationship(row.relationships), entity: rowToEntity(row.entities) }));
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
   * Entities whose name, qualified name or description contains a term of
   * the query, wherever in it and whatever its case (`analysis` finds
   * `runAnalysis`). Terms are separated by spaces; an entity matching any of
   * them is found.
   *
   * Ranked the same way on every run: a name or a qualified name (a file's
   * path) that is the query first, then a path that ends with it, then the
   * entities with more of the terms in their name, a name that begins with
   * the first term, the shorter name, and last the qualified name and the id.
   * Any other match in the path or the description alone comes after every
   * match in a name.
   *
   * Terms of three characters or more are answered from the trigram index
   * (`entities_search`); a shorter one cannot be, and the entities are read
   * through instead.
   *
   * @param query - The terms to look for.
   * @param options - Only entities of `type`; at most `limit` (default 50).
   * @returns Matching entities, the closest first.
   */
  async searchEntities(
    query: string,
    options?: { type?: string; limit?: number },
  ): Promise<Entity[]> {
    if (!this.db) throw new GraphError('Database not initialized', 'NOT_INITIALIZED');

    try {
      const terms = [...new Set(query.toLowerCase().split(/\s+/).filter(Boolean))].slice(0, MAX_SEARCH_TERMS);
      if (terms.length === 0) return [];
      const limit = options?.limit ?? 50;
      const indexed = terms.every((t) => [...t].length >= 3);
      const params: Record<string, string | number> = { q: terms.join(' '), limit };
      terms.forEach((t, i) => (params[`t${i}`] = t));

      // Which entities match: the index when it can answer, a read of the table when a term is too short for it
      const contains = (column: string, i: number): string => `instr(lower(${column}), @t${i}) > 0`;
      let from: string;
      let where: string;
      if (indexed) {
        from = 'entities_search s JOIN entities e ON e.rowid = s.rowid';
        where = 'entities_search MATCH @match';
        params['match'] = terms.map((t) => `"${t.replace(/"/g, '""')}"`).join(' OR ');
      } else {
        from = 'entities e';
        where = `(${terms.map((_, i) => `${contains('e.name', i)} OR ${contains('e.qualified_name', i)} OR ${contains("coalesce(e.description, '')", i)}`).join(' OR ')})`;
      }
      if (options?.type) {
        where += ' AND e.type = @type';
        params['type'] = options.type;
      }

      const sql = `
        SELECT e.*
        FROM ${from}
        WHERE ${where}
        ORDER BY
          (lower(e.name) = @q OR lower(e.qualified_name) = @q) DESC,
          (substr(lower(e.qualified_name), -length(@q) - 1) = '/' || @q) DESC,
          (${terms.map((_, i) => `(${contains('e.name', i)})`).join(' + ')}) DESC,
          (instr(lower(e.name), @t0) = 1) DESC,
          length(e.name),
          e.qualified_name,
          e.id
        LIMIT @limit
      `;
      return (this.db.prepare(sql).all(params) as Array<Record<string, unknown>>).map(rowToEntity);
    } catch (error) {
      throw new GraphError(
        'Entity search failed',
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
