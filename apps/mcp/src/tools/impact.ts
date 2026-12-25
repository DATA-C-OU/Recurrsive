/**
 * @module @recurrsive/mcp/tools/impact
 *
 * How the local tools say what depends on an entity (`analyze_impact`) and
 * what an entity depends on (`trace_dependency`), as the graph answers both
 * (`dependence`).
 *
 * @packageDocumentation
 */

import { counted, plural, type Entity } from '@recurrsive/core';
import { isRecorded, type Dependence } from '@recurrsive/graph';

/** The entities reached: how many of each type, then the nearest of them. */
function reachedLines({ all, by_type, nearest }: Dependence, title: string): string[] {
  return [
    '| Type | Count |',
    '| --- | --- |',
    ...by_type.map(({ type, count }) => `| ${type} | ${count} |`),
    '',
    `## ${title} (${nearest.length}${all > nearest.length ? ` of ${all}` : ''}, nearest first)`,
    '',
    ...nearest.map(({ entity: e, steps }) => `- **${e.qualified_name}** (${e.type}, ${steps === 1 ? 'direct' : `${steps} steps away`}) — \`${e.id}\``),
    ...(all > nearest.length ? ['', `*… and ${counted(all - nearest.length)} more*`] : []),
  ];
}

/** What both answers begin with. */
const headed = (title: string, { entity, notes }: Dependence): string[] => [
  `# ${title}`,
  '',
  `**Entity:** ${entity.qualified_name} (\`${entity.type}\`) · **ID:** ${entity.id}`,
  ...notes.map((n) => `> ${n}`),
  '',
];

/** The entity, how many depend on it directly and in all, and which. */
export function impactReport(dependents: Dependence): string {
  if (!isRecorded(dependents)) return dependents.notes.join(' ');
  const { entity, direct, all } = dependents;
  return [
    ...headed(`What depends on ${entity.name}`, dependents),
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

/** Whether a chain leads to the entity asked for, and its steps. */
function chainLines(target: Entity, chain: readonly Entity[]): string[] {
  const answer = chain.length === 0 ? ['No: no chain of imports, package dependencies or model use leads to it.']
    : chain.length === 1 ? ['It is the same entity.']
      : [`Yes, ${chain.length === 2 ? 'directly' : `by ${plural(chain.length - 1, 'step')}`}. The shortest chain:`, '', ...chain.map((e, i) => `${i + 1}. **${e.qualified_name}** (${e.type}) — \`${e.id}\``)];
  return [`## Does it depend on ${target.qualified_name}?`, '', ...answer, ''];
}

/** What an entity depends on, directly and through others; and, for a target, the shortest chain that leads to it. */
export function dependencyReport(dependencies: Dependence, target?: Entity): string {
  if (!isRecorded(dependencies)) return dependencies.notes.join(' ');
  const { entity, direct, all } = dependencies;
  return [
    ...headed(`What ${entity.name} depends on`, dependencies),
    ...(target ? chainLines(target, dependencies.chain ?? []) : []),
    `- **Direct dependencies:** ${direct}`,
    `- **All dependencies (transitively):** ${all}`,
    '',
    ...(all === 0 ? ['It imports and uses nothing that the analysis recorded.'] : reachedLines(dependencies, 'Dependencies')),
    '',
    '_Dependencies are followed through imports, package dependencies and model use as recorded at the last analysis._',
  ].join('\n');
}
