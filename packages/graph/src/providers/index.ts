/**
 * @module providers
 *
 * Barrel export for graph backend providers.
 *
 * @packageDocumentation
 */

export type { ExtendedGraphClient, GraphStats, Neighborhood, NeighborOptions, GraphListOptions } from './types.js';

export {
  SqliteGraphClient,
  createSqliteClient,
  type SqliteConfig,
} from './sqlite.js';
