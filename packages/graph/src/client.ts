/**
 * @module client
 *
 * Factory function for creating a configured graph client instance.
 *
 * This is the primary entry point for consumers who want a graph
 * backend without caring about the concrete implementation.
 *
 * @packageDocumentation
 */

import type { GraphClient } from '@recurrsive/core';
import { GraphError } from '@recurrsive/core';
import type { ExtendedGraphClient } from './providers/types.js';
import { createSqliteClient } from './providers/sqlite.js';

// ---------------------------------------------------------------------------
// Configuration
// ---------------------------------------------------------------------------

/** Configuration for creating a graph client. */
export interface GraphConfig {
  /** Backend provider: embedded SQLite via `better-sqlite3`. */
  provider: 'sqlite';

  /**
   * File path for the SQLite database.
   * Required when `provider` is `'sqlite'`.
   * Use `':memory:'` for an ephemeral in-memory database.
   *
   * @example `'./data/recurrsive.db'`
   */
  sqlitePath?: string;

  /**
   * Whether to automatically run schema migrations on creation
   * (default `true`).
   */
  autoMigrate?: boolean;
}

// ---------------------------------------------------------------------------
// Factory
// ---------------------------------------------------------------------------

/**
 * Create a graph client for the specified backend provider.
 *
 * This factory is the recommended way to obtain a graph client —
 * callers only need to supply a {@link GraphConfig} and receive a
 * fully-initialized {@link ExtendedGraphClient} ready for use.
 *
 * @param config - Graph client configuration.
 * @returns A connected and (optionally) migrated graph client.
 * @throws {GraphError} If required configuration is missing or
 *   connection / migration fails.
 *
 * @example
 * ```ts
 * import { createGraphClient } from '@recurrsive/graph';
 *
 * const client = await createGraphClient({
 *   provider: 'sqlite',
 *   sqlitePath: './data/recurrsive.db',
 * });
 * ```
 */
export async function createGraphClient(config: GraphConfig): Promise<ExtendedGraphClient> {
  const autoMigrate = config.autoMigrate ?? true;

  switch (config.provider as string) {
    case 'sqlite': {
      if (!config.sqlitePath) {
        throw new GraphError(
          'sqlitePath is required for the sqlite provider',
          'CONFIG_MISSING',
        );
      }
      return createSqliteClient(
        { path: config.sqlitePath },
        autoMigrate,
      );
    }

    default:
      // Only SQLite is supported. (An Apache AGE backend existed but was never
      // verified against a real database; it was removed rather than shipped.)
      throw new GraphError(
        `Unknown graph provider: "${String(config.provider)}" (supported: "sqlite")`,
        'UNKNOWN_PROVIDER',
      );
  }
}

/**
 * Create a read-only graph client (typed as {@link GraphClient}).
 *
 * This is a convenience wrapper that returns only the read interface,
 * useful for analyzers that should not mutate the graph.
 *
 * @param config - Graph client configuration.
 * @returns A connected, read-only graph client.
 * @throws {GraphError} If configuration or connection fails.
 */
export async function createReadOnlyGraphClient(config: GraphConfig): Promise<GraphClient> {
  return createGraphClient(config);
}
