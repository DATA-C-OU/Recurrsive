/**
 * @module providers
 *
 * Barrel export for graph backend providers.
 *
 * @packageDocumentation
 */

export type { ExtendedGraphClient, GraphStats, Neighborhood, NeighborOptions } from './types.js';

export {
  SqliteGraphClient,
  createSqliteClient,
  type SqliteConfig,
} from './sqlite.js';
