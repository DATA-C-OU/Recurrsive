/**
 * @module @recurrsive/mcp/tools/connections
 *
 * How the graph tools say what an entity is connected to: its own
 * relationships, a kind at a time ("Imported by"), with how many there are,
 * and those shown named by their path or qualified name. An answer is read by
 * an agent that pays for its length, so each kind is a page, and says so.
 *
 * @packageDocumentation
 */

import type { Entity } from '@recurrsive/core';
import type { ConnectionGroup } from '@recurrsive/graph';

/** `Imported by (1,307, 1 to 20 shown)`: a kind of connection, how many there are, and which of them follow. */
function kindTitle(group: ConnectionGroup, offset: number): string {
  const { total, connections } = group;
  const shown = connections.length === total
    ? ''
    : connections.length === 0 ? `, none from ${(offset + 1).toLocaleString('en-US')} on` : `, ${(offset + 1).toLocaleString('en-US')} to ${(offset + connections.length).toLocaleString('en-US')} shown`;
  return `${group.label} (${total.toLocaleString('en-US')}${shown})`;
}

/** An entity's connections as sections, each entity with its id, and how the rest of a longer kind is read. */
export function connectionSections(groups: readonly ConnectionGroup[], offset = 0): string[] {
  if (groups.length === 0) return ['No connections of this kind are in the graph.', ''];
  return groups.flatMap((group) => {
    const next = offset + group.connections.length;
    return [
      `### ${kindTitle(group, offset)}`,
      '',
      ...group.connections.map(({ entity }) => `- **${entity.qualified_name}** (${entity.type}) — \`${entity.id}\``),
      ...(group.connections.length > 0 && next < group.total
        ? ['', `_The rest: \`get_entity\` with \`direction\` "${group.direction}", \`relationship\` "${group.type}" and \`offset\` ${next}._`]
        : []),
      '',
    ];
  });
}

/**
 * An entity's connections in one line a kind:
 * `- Imported by (1,307, 1 to 30 shown): src/a.ts (file), …`. What is named
 * after the entity (a file's function, `src/a.ts#run`) goes by the rest of its name.
 */
export function connectionLines(of: Entity, groups: readonly ConnectionGroup[]): string[] {
  const nameOf = (entity: Entity): string => entity.qualified_name.startsWith(`${of.qualified_name}#`) ? entity.qualified_name.slice(of.qualified_name.length + 1) : entity.qualified_name;
  return groups.map((group) => `- ${kindTitle(group, 0)}: ${group.connections.map(({ entity }) => `${nameOf(entity)} (${entity.type})`).join(', ')}`);
}

/** How many connections of each kind an entity has: `Imports 35 · Imported by 1,307`. */
export const connectionCounts = (groups: readonly ConnectionGroup[]): string =>
  groups.map((group) => `${group.label} ${group.total.toLocaleString('en-US')}`).join(' · ');
