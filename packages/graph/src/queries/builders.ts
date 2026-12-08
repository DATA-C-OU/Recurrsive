/**
 * @module queries/builders
 *
 * Reusable, parameterized graph queries for the SQLite graph store
 * (recursive CTEs over the `entities` and `relationships` tables).
 *
 * @packageDocumentation
 */

/** A parameterized SQL query with positional (`?`) bind parameters. */
export interface ParameterizedQuery {
  sql: string;
  params: unknown[];
}

// ---------------------------------------------------------------------------
// Internal helpers
// ---------------------------------------------------------------------------

// ---------------------------------------------------------------------------
// Query Builders
// ---------------------------------------------------------------------------

/**
 * Build a query that finds the full dependency tree for an entity,
 * following `depends_on`, `imports`, and `references` edges.
 *
 * @param entityId - UUID of the root entity.
 * @returns Parameterized query object.
 */
export function findDependencyTree(
  entityId: string
): ParameterizedQuery {
  return {
    sql: `
WITH RECURSIVE dep_tree(entity_id, depth, path) AS (
  SELECT ?, 0, ?
  UNION ALL
  SELECT r.target_id, dt.depth + 1, dt.path || ',' || r.target_id
  FROM dep_tree dt
  JOIN relationships r ON r.source_id = dt.entity_id
    AND r.type IN ('depends_on', 'imports', 'references')
  WHERE dt.depth < 20
    AND INSTR(dt.path, r.target_id) = 0
)
SELECT DISTINCT e.*
FROM dep_tree dt
JOIN entities e ON e.id = dt.entity_id
ORDER BY dt.depth;`.trim(),
    params: [entityId, entityId],
  };
}
