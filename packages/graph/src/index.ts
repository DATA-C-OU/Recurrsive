/**
 * @module @recurrsive/graph
 *
 * Knowledge Graph engine for Recurrsive — the digital twin storage
 * layer.
 *
 * Storage is SQLite (a persistent file, or `:memory:`), walked one distance
 * at a time, with transactional snapshot sync.
 *
 * ## Quick Start
 *
 * ```ts
 * import { createGraphClient } from '@recurrsive/graph';
 *
 * const client = await createGraphClient({
 *   provider: 'sqlite',
 *   sqlitePath: ':memory:',
 * });
 *
 * await client.upsertMany([myEntity], []);
 * const entity = await client.getEntity(myEntity.id);
 * await client.dispose();
 * ```
 *
 * @packageDocumentation
 */

// ─── Client Factory ──────────────────────────────────────────────────────────

export {
  createGraphClient,
  type GraphConfig,
} from './client.js';

// ─── Providers ───────────────────────────────────────────────────────────────

export {
  type ConnectionDirection,
  type ConnectionGroup,
  type ConnectionOptions,
  type ExtendedGraphClient,
  type GraphListOptions,
  type GraphStats,
  type ListedEntity,
  type Named,
  type Neighborhood,
  type NeighborOptions,
  type Reach,
  type ReachOptions,
  CONNECTIONS_SHOWN,
  DEPENDENCE,
  SqliteGraphClient,
  createSqliteClient,
  type SqliteConfig,
} from './providers/index.js';

// ─── The parts of a system ───────────────────────────────────────────────────

export { circleWords, mapOf, mapWords, partAt, type Part, type PartsInput, type PartUse, type SystemMap } from './parts.js';

// ─── What depends on what ────────────────────────────────────────────────────

export { dependence, DEPENDENCE_SHOWN, isRecorded, unnamedWords, type Dependence } from './dependence.js';

// ─── The graph as a file ─────────────────────────────────────────────────────

export {
  graphExportFormatOf,
  GRAPH_EXPORT_FILE_TYPES,
  GRAPH_EXPORT_FORMATS,
  type GraphExportFormat,
  type GraphSnapshot,
} from './snapshot.js';

// ─── Migrations ──────────────────────────────────────────────────────────────

export { migrate, MIGRATIONS, type Migration } from './migrations/index.js';
