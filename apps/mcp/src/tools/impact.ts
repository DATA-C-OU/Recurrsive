/**
 * @module @recurrsive/mcp/tools/impact
 *
 * What `analyze_impact` says depends on an entity: dependents are reached
 * through imports, package dependencies and model use, followed transitively.
 * Symbols inside a file have only "contains" edges (calls are not
 * extracted), so a function, class or endpoint is answered for its file, and
 * the answer says so.
 *
 * @packageDocumentation
 */

import type { Entity } from '@recurrsive/core';
import type { ExtendedGraphClient } from '@recurrsive/graph';

const TRACKED = new Set(['file', 'module', 'dependency', 'model']);
const SHOWN = 30;

interface Dependent {
  id: string;
  name: string;
  type: string;
  depth: number;
}

/** The entity whose dependents are recorded, and what was said about the choice; a sentence when there is none. */
export async function answeredFor(graph: ExtendedGraphClient, asked: Entity): Promise<{ entity: Entity; notes: string[] } | string> {
  if (TRACKED.has(asked.type)) return { entity: asked, notes: [] };
  const owners = await graph.query(
    `SELECT e.* FROM relationships r JOIN entities e ON e.id = r.source_id WHERE r.target_id = ? AND r.type = 'contains' AND e.type = 'file' LIMIT 1`,
    [asked.id],
  );
  const owner = owners[0] as Record<string, unknown> | undefined;
  const file = owner?.['id'] ? await graph.getEntity(String(owner['id'])) : null;
  if (!file) {
    return `${asked.name} is a ${asked.type}: what depends on it is not recorded in the graph (calls between functions are not extracted), and no file contains it.`;
  }
  return {
    entity: file,
    notes: [`${asked.name} is a ${asked.type}; calls between functions are not extracted, so this lists what depends on its file, ${file.name}. Code that imports the file may not use this ${asked.type}.`],
  };
}

/** Everything that depends on the entity, nearest first. */
export async function dependentsOf(graph: ExtendedGraphClient, entity: Entity): Promise<Dependent[]> {
  const rows = await graph.query(`
WITH RECURSIVE rev_tree(entity_id, depth, path) AS (
  SELECT ?, 0, ?
  UNION ALL
  SELECT r.source_id, rt.depth + 1, rt.path || ',' || r.source_id
  FROM rev_tree rt
  JOIN relationships r ON r.target_id = rt.entity_id
    AND r.type IN ('depends_on', 'imports', 'uses_model')
  WHERE rt.depth < 20
    AND INSTR(rt.path, r.source_id) = 0
)
SELECT e.id, e.name, e.type, MIN(rt.depth) AS depth
FROM rev_tree rt
JOIN entities e ON e.id = rt.entity_id
WHERE e.id <> ?
GROUP BY e.id
ORDER BY depth, e.name;`.trim(), [entity.id, entity.id, entity.id]);
  return rows.map((row) => {
    const r = row as Record<string, unknown>;
    return { id: String(r['id']), name: String(r['name']), type: String(r['type']), depth: Number(r['depth']) };
  });
}

/** The dependents by type, then the nearest of them. */
function dependentLines(dependents: readonly Dependent[]): string[] {
  if (dependents.length === 0) {
    return [
      'Nothing in the analysed code imports or uses it. Entry points (servers, command-line tools, tests, scripts) ' +
      'are imported by nothing, so this alone does not make it unused.',
    ];
  }
  const byType = new Map<string, number>();
  for (const dep of dependents) byType.set(dep.type, (byType.get(dep.type) ?? 0) + 1);
  const shown = dependents.slice(0, SHOWN);
  return [
    '| Type | Count |',
    '| --- | --- |',
    ...[...byType.entries()].sort(([, a], [, b]) => b - a).map(([type, count]) => `| ${type} | ${count} |`),
    '',
    `## Dependents (${shown.length}${dependents.length > SHOWN ? ` of ${dependents.length}` : ''}, nearest first)`,
    '',
    ...shown.map((dep) => `- **${dep.name}** (${dep.type}, ${dep.depth === 1 ? 'direct' : `${dep.depth} steps away`}) — \`${dep.id}\``),
    ...(dependents.length > SHOWN ? ['', `*… and ${dependents.length - SHOWN} more*`] : []),
  ];
}

/** The answer: the entity, how many depend on it directly and in all, and which. */
export function impactReport(entity: Entity, notes: readonly string[], dependents: readonly Dependent[]): string {
  return [
    `# What depends on ${entity.name}`,
    '',
    `**Entity:** ${entity.name} (\`${entity.type}\`) · **ID:** ${entity.id}`,
    ...notes.map((n) => `> ${n}`),
    '',
    `- **Direct dependents:** ${dependents.filter((d) => d.depth === 1).length}`,
    `- **All dependents (transitively):** ${dependents.length}`,
    '',
    ...dependentLines(dependents),
    '',
    '_Dependents are followed through imports, package dependencies and model use as recorded at the last analysis._',
  ].join('\n');
}
