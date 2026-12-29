/**
 * @module @recurrsive/mcp/tools/impact
 *
 * How `trace_entity_here` says what depends on an entity, or what an entity
 * depends on, as the graph answers both (`dependence`).
 *
 * @packageDocumentation
 */

import { counted, plural, type Entity } from '@recurrsive/core';
import { isRecorded, type Dependence } from '@recurrsive/graph';

/** What is followed, and how each direction is said. */
const SAID = {
  in: {
    heading: (name: string) => `What depends on ${name}`, reached: 'Dependents',
    none: 'Nothing in the analyzed code imports or uses it. Entry points (servers, command-line tools, tests, scripts) are imported by nothing, so this alone does not make it unused.',
    leads: (from: string, to: string) => `Does ${to} depend on ${from}?`,
  },
  out: {
    heading: (name: string) => `What ${name} depends on`, reached: 'Dependencies',
    none: 'It imports and uses nothing that the analysis recorded.',
    leads: (_from: string, to: string) => `Does it depend on ${to}?`,
  },
} as const;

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

/** Whether a chain leads from the one entity to the other, and its steps. */
function chainLines(question: string, chain: readonly Entity[]): string[] {
  const answer = chain.length === 0 ? ['No: no chain of imports, package dependencies or model use leads to it.']
    : chain.length === 1 ? ['It is the same entity.']
      : [`Yes, ${chain.length === 2 ? 'directly' : `by ${plural(chain.length - 1, 'step')}`}. The shortest chain:`, '', ...chain.map((e, i) => `${i + 1}. **${e.qualified_name}** (${e.type}) — \`${e.id}\``)];
  return [`## ${question}`, '', ...answer, ''];
}

/** What depends on an entity (`in`) or what it depends on (`out`), directly and through others; and, for another entity, the shortest chain between the two. */
export function dependenceReport(found: Dependence, direction: 'in' | 'out', to?: Entity): string {
  if (!isRecorded(found)) return found.notes.join(' ');
  const { entity, direct, all, notes } = found;
  const said = SAID[direction];
  const what = said.reached.toLowerCase();
  return [
    `# ${said.heading(entity.name)}`,
    '',
    `**Entity:** ${entity.qualified_name} (\`${entity.type}\`) · **ID:** ${entity.id}`,
    ...notes.map((n) => `> ${n}`),
    '',
    ...(to ? chainLines(said.leads(entity.qualified_name, to.qualified_name), found.chain ?? []) : []),
    `- **Direct ${what}:** ${direct}`,
    `- **All ${what} (transitively):** ${all}`,
    '',
    ...(all === 0 ? [said.none] : reachedLines(found, said.reached)),
    '',
    `_${said.reached} are followed through imports, package dependencies and model use as recorded at the last analysis._`,
  ].join('\n');
}
