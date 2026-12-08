/**
 * @module @recurrsive/graph
 *
 * Knowledge Graph engine for Recurrsive — the digital twin storage
 * layer.
 *
 * Storage is SQLite (a persistent file, or `:memory:`), with recursive
 * CTE-based traversal and transactional snapshot sync.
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
 * await client.upsertEntity(myEntity);
 * const entity = await client.getEntity(myEntity.id);
 * await client.dispose();
 * ```
 *
 * @packageDocumentation
 */

// ─── Client Factory ──────────────────────────────────────────────────────────

export {
  createGraphClient,
  createReadOnlyGraphClient,
  type GraphConfig,
} from './client.js';

// ─── Providers ───────────────────────────────────────────────────────────────

export {
  type ExtendedGraphClient,
  type GraphStats,
  type Neighborhood,
  type NeighborOptions,
  type GraphListOptions,
  SqliteGraphClient,
  createSqliteClient,
  type SqliteConfig,
} from './providers/index.js';

// ─── Snapshot files ──────────────────────────────────────────────────────────

export {
  exportGraphSnapshot,
  importGraphSnapshot,
  readGraphSnapshot,
  isSnapshotRefusal,
  MAX_SNAPSHOT_RECORDS,
  type GraphSnapshot,
  type SnapshotImport,
  type SnapshotRefusal,
} from './snapshot.js';

// ─── Migrations ──────────────────────────────────────────────────────────────

export { migrate, MIGRATIONS, type Migration } from './migrations/index.js';

// ─── Query Builders ──────────────────────────────────────────────────────────

export { findDependencyTree, type ParameterizedQuery } from './queries/index.js';
