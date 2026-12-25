/**
 * @module @recurrsive/mcp/tools/impact
 *
 * What depends on an entity (`analyze_impact`) and what an entity depends on
 * (`trace_dependency`): the same relationships (imports, package
 * dependencies and model use), followed transitively one way or the other.
 * Symbols inside a file have only "contains" edges (calls are not
 * extracted), so a function, class or endpoint is answered for its file, and
 * the answer says so.
 *
 * @packageDocumentation
 */

import { plural, type Entity, type RelationType, counted } from '@recurrsive/core';
import type { ExtendedGraphClient, Reach } from '@recurrsive/graph';

const TRACKED = new Set(['file', 'module', 'dependency', 'model']);
/** Relationships that make their source depend on their target. */
const DEPENDENCE: readonly RelationType[] = ['depends_on', 'imports', 'uses_model'];
/** Entities a list shows, the nearest ones: an answer's length is paid for by whoever reads it. */
const SHOWN = 30;

/** The entity whose dependence is recorded, and what was said about the choice; a sentence when there is none. */
export async function answeredFor(graph: ExtendedGraphClient, asked: Entity): Promise<{ entity: Entity; notes: string[] } | string> {
  if (TRACKED.has(asked.type)) return { entity: asked, notes: [] };
  const file = (await graph.connections(asked.id, { direction: 'in', type: 'contains' }))[0]?.connections.find((c) => c.entity.type === 'file')?.entity;
  if (!file) {
    return `${asked.name} is a ${asked.type}: what depends on it, and what it depends on, is not recorded in the graph (calls between functions are not extracted), and no file contains it.`;
  }
  return {
    entity: file,
    notes: [`${asked.name} is a ${asked.type}; calls between functions are not extracted, so this answers for its file, ${file.qualified_name}. What holds for the file may not hold for this ${asked.type}.`],
  };
}

/** What depends on the entity, directly or through others (`in`), or what it depends on (`out`). */
export const dependenceOf = (graph: ExtendedGraphClient, entity: Entity, direction: 'in' | 'out'): Promise<Reach> =>
  graph.reach(entity.id, { direction, types: DEPENDENCE });

/** The entities reached, but for the one asked about: how many of each type, then the nearest of them. */
function reachedLines(reached: Reach, title: string): string[] {
  const others = reached.entities.filter((e) => reached.hops[e.id] !== 0);
  const byType = new Map<string, number>();
  for (const e of others) byType.set(e.type, (byType.get(e.type) ?? 0) + 1);
  const shown = others.slice(0, SHOWN);
  return [
    '| Type | Count |',
    '| --- | --- |',
    ...[...byType.entries()].sort(([, a], [, b]) => b - a).map(([type, count]) => `| ${type} | ${count} |`),
    '',
    `## ${title} (${shown.length}${others.length > SHOWN ? ` of ${others.length}` : ''}, nearest first)`,
    '',
    ...shown.map((e) => `- **${e.qualified_name}** (${e.type}, ${reached.hops[e.id] === 1 ? 'direct' : `${reached.hops[e.id]} steps away`}) — \`${e.id}\``),
    ...(others.length > SHOWN ? ['', `*… and ${counted(others.length - SHOWN)} more*`] : []),
  ];
}

/** How many entities were reached, directly and in all. */
const reachOf = (reached: Reach): { direct: number; all: number } => {
  const steps = Object.values(reached.hops).filter((n) => n > 0);
  return { direct: steps.filter((n) => n === 1).length, all: steps.length };
};

/** The answer: the entity, how many depend on it directly and in all, and which. */
export function impactReport(entity: Entity, notes: readonly string[], dependents: Reach): string {
  const { direct, all } = reachOf(dependents);
  return [
    `# What depends on ${entity.name}`,
    '',
    `**Entity:** ${entity.qualified_name} (\`${entity.type}\`) · **ID:** ${entity.id}`,
    ...notes.map((n) => `> ${n}`),
    '',
    `- **Direct dependents:** ${direct}`,
    `- **All dependents (transitively):** ${all}`,
    '',
    ...(all === 0
      ? ['Nothing in the analyzed code imports or uses it. Entry points (servers, command-line tools, tests, scripts) ' +
         'are imported by nothing, so this alone does not make it unused.']
      : reachedLines(dependents, 'Dependents')),
    '',
    '_Dependents are followed through imports, package dependencies and model use as recorded at the last analysis._',
  ].join('\n');
}

/** The shortest chain by which an entity depends on another: each entity on it, from the first to the last. */
function chainTo(reached: Reach, target: string): Entity[] {
  const byId = new Map(reached.entities.map((e) => [e.id, e]));
  const chain: Entity[] = [];
  for (let at: string | undefined = target; at !== undefined; at = reached.via[at]) {
    const entity = byId.get(at);
    if (entity) chain.unshift(entity);
  }
  return chain;
}

/** What an entity depends on, directly and through others; and, for a target, the shortest chain that leads to it. */
export function dependencyReport(source: Entity, notes: readonly string[], dependencies: Reach, target?: Entity): string {
  const { direct, all } = reachOf(dependencies);
  const chain = target && dependencies.hops[target.id] !== undefined ? chainTo(dependencies, target.id) : [];
  return [
    `# What ${source.name} depends on`,
    '',
    `**Entity:** ${source.qualified_name} (\`${source.type}\`) · **ID:** ${source.id}`,
    ...notes.map((n) => `> ${n}`),
    '',
    ...(target
      ? [
          `## Does it depend on ${target.qualified_name}?`,
          '',
          ...(chain.length === 0
            ? ['No: no chain of imports, package dependencies or model use leads to it.']
            : chain.length === 1
              ? ['It is the same entity.']
              : [`Yes, ${chain.length === 2 ? 'directly' : `by ${plural(chain.length - 1, 'step')}`}. The shortest chain:`, '', ...chain.map((e, i) => `${i + 1}. **${e.qualified_name}** (${e.type}) — \`${e.id}\``)]),
          '',
        ]
      : []),
    `- **Direct dependencies:** ${direct}`,
    `- **All dependencies (transitively):** ${all}`,
    '',
    ...(all === 0 ? ['It imports and uses nothing that the analysis recorded.'] : reachedLines(dependencies, 'Dependencies')),
    '',
    '_Dependencies are followed through imports, package dependencies and model use as recorded at the last analysis._',
  ].join('\n');
}
