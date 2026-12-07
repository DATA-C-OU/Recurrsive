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
 * Build a query that traces the call chain starting from a function
 * entity, walking up to `maxDepth` hops along `calls` edges.
 *
 * @param functionId - UUID of the starting function entity.
 * @param maxDepth - Maximum traversal depth (default `5`).
 * @returns Parameterized query object.
 */
export function findCallChain(
  functionId: string,
  maxDepth: number = 5
): ParameterizedQuery {
  // SQLite: recursive CTE following calls relationships
  return {
    sql: `
WITH RECURSIVE call_chain(entity_id, depth, path) AS (
  SELECT ?, 0, ?
  UNION ALL
  SELECT r.target_id, cc.depth + 1, cc.path || ',' || r.target_id
  FROM call_chain cc
  JOIN relationships r ON r.source_id = cc.entity_id AND r.type = 'calls'
  WHERE cc.depth < ?
    AND INSTR(cc.path, r.target_id) = 0
)
SELECT DISTINCT e.*
FROM call_chain cc
JOIN entities e ON e.id = cc.entity_id
ORDER BY cc.depth;`.trim(),
    params: [functionId, functionId, maxDepth],
  };
}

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

/**
 * Build a query that finds the full AI workflow for an agent — the
 * models it uses, tools it invokes, prompts it holds, and other
 * agents it delegates to.
 *
 * @param agentId - UUID of the agent entity.
 * @returns Parameterized query object.
 */
export function findAIWorkflow(
  agentId: string
): ParameterizedQuery {
  return {
    sql: `
SELECT e.*, r.type AS rel_type, r.id AS rel_id, r.properties AS rel_properties,
       t.id AS target_id, t.type AS target_type, t.name AS target_name,
       t.qualified_name AS target_qualified_name, t.properties AS target_properties
FROM entities e
JOIN relationships r ON r.source_id = e.id
JOIN entities t ON t.id = r.target_id
WHERE e.id = ?
  AND r.type IN ('uses_model', 'uses_tool', 'has_prompt', 'invokes_agent',
                 'retrieves_from', 'embeds_with', 'evaluates_with');`.trim(),
    params: [agentId],
  };
}

/**
 * Build a query to discover potentially dead code — functions that
 * are never called by anything else within a given repository.
 *
 * @param repoId - UUID of the repository entity.
 * @returns Parameterized query object.
 */
export function findDeadCode(
  repoId: string
): ParameterizedQuery {
  return {
    sql: `
WITH repo_functions AS (
  SELECT e.id
  FROM entities e
  JOIN relationships r_contains ON r_contains.target_id = e.id
    AND r_contains.type = 'contains'
  WHERE e.type = 'function'
    AND EXISTS (
      WITH RECURSIVE ancestry(eid) AS (
        SELECT ?
        UNION ALL
        SELECT rc.target_id
        FROM ancestry a
        JOIN relationships rc ON rc.source_id = a.eid AND rc.type = 'contains'
      )
      SELECT 1 FROM ancestry WHERE eid = r_contains.source_id
    )
)
SELECT e.*
FROM entities e
JOIN repo_functions rf ON rf.id = e.id
WHERE NOT EXISTS (
  SELECT 1 FROM relationships r
  WHERE r.target_id = e.id AND r.type = 'calls'
);`.trim(),
    params: [repoId],
  };
}

/**
 * Build a query to find circular dependency chains within a
 * repository.
 *
 * @param repoId - UUID of the repository entity.
 * @returns Parameterized query object.
 */
export function findCircularDeps(
  repoId: string
): ParameterizedQuery {
  // SQLite: find cycles via recursive CTE with path tracking, scoped to repo
  return {
    sql: `
WITH RECURSIVE ancestry(eid) AS (
  SELECT ?
  UNION ALL
  SELECT rc.target_id
  FROM ancestry a
  JOIN relationships rc ON rc.source_id = a.eid AND rc.type = 'contains'
),
dep_walk(start_id, current_id, depth, path, is_cycle) AS (
  SELECT r.source_id, r.target_id, 1,
         r.source_id || ',' || r.target_id,
         CASE WHEN r.source_id = r.target_id THEN 1 ELSE 0 END
  FROM relationships r
  WHERE r.type IN ('depends_on', 'imports')
    AND r.source_id IN (SELECT eid FROM ancestry)
  UNION ALL
  SELECT dw.start_id, r.target_id, dw.depth + 1,
         dw.path || ',' || r.target_id,
         CASE WHEN r.target_id = dw.start_id THEN 1 ELSE 0 END
  FROM dep_walk dw
  JOIN relationships r ON r.source_id = dw.current_id
    AND r.type IN ('depends_on', 'imports')
  WHERE dw.depth < 10
    AND dw.is_cycle = 0
    AND (INSTR(dw.path, r.target_id) = 0 OR r.target_id = dw.start_id)
)
SELECT DISTINCT dw.path, dw.depth
FROM dep_walk dw
WHERE dw.is_cycle = 1
ORDER BY dw.depth;`.trim(),
    params: [repoId],
  };
}

/**
 * Build a query to find all prompts associated with a specific agent.
 *
 * @param agentId - UUID of the agent entity.
 * @returns Parameterized query object.
 */
export function findAllPromptsForAgent(
  agentId: string
): ParameterizedQuery {
  return {
    sql: `
SELECT p.*
FROM entities p
JOIN relationships r ON r.target_id = p.id
WHERE r.source_id = ?
  AND r.type = 'has_prompt'
  AND p.type = 'prompt'
ORDER BY p.name;`.trim(),
    params: [agentId],
  };
}

/**
 * Build a query to find all model usage across the graph — which
 * agents or functions use which models.
 *
 * @returns Parameterized query object.
 */
export function findModelUsage(
): ParameterizedQuery {
  return {
    sql: `
SELECT c.id AS consumer_id, c.type AS consumer_type, c.name AS consumer_name,
       m.id AS model_id, m.name AS model_name, m.properties AS model_properties,
       r.properties AS usage_properties
FROM relationships r
JOIN entities c ON c.id = r.source_id
JOIN entities m ON m.id = r.target_id
WHERE r.type = 'uses_model'
  AND m.type = 'model'
ORDER BY m.name, c.name;`.trim(),
    params: [],
  };
}

/**
 * Build a query to find entities whose name or qualified_name matches
 * a pattern, optionally filtered by entity type.
 *
 * @param pattern - Search pattern (uses `LIKE`/`CONTAINS` semantics).
 * @param entityType - Optional entity type filter.
 * @returns Parameterized query object.
 */
export function findEntitiesByPattern(
  pattern: string,
  entityType?: string
): ParameterizedQuery {
  const likePattern = `%${pattern}%`;

  if (entityType) {
    return {
      sql: `
SELECT e.*
FROM entities e
WHERE (e.name LIKE ? OR e.qualified_name LIKE ?)
  AND e.type = ?
ORDER BY e.name;`.trim(),
      params: [likePattern, likePattern, entityType],
    };
  }

  return {
    sql: `
SELECT e.*
FROM entities e
WHERE (e.name LIKE ? OR e.qualified_name LIKE ?)
ORDER BY e.name;`.trim(),
    params: [likePattern, likePattern],
  };
}
