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
  SqliteGraphClient,
  createSqliteClient,
  type SqliteConfig,
} from './providers/index.js';

// ─── Migrations ──────────────────────────────────────────────────────────────

export {
  migrate,
  getMigrationStatements,
  MIGRATION_NAME,
  type MigrationProvider,
  type MigrationResult,
} from './migrations/index.js';

// ─── Query Builders ──────────────────────────────────────────────────────────

export {
  findCallChain,
  findDependencyTree,
  findAIWorkflow,
  findDeadCode,
  findCircularDeps,
  findAllPromptsForAgent,
  findModelUsage,
  findEntitiesByPattern,
} from './queries/index.js';
