/**
 * @module @recurrsive/graph/dependence
 *
 * What depends on an entity, and what it depends on: the same relationships
 * (imports, package dependencies and model use), followed transitively one
 * way or the other. What is inside a file has only "contains" edges (calls
 * are not in the graph), so a function, class or endpoint is answered for its
 * file, and the answer says so.
 *
 * @packageDocumentation
 */

import { plural, type Entity, type EntityType } from '@recurrsive/core';
import { DEPENDENCE, type ConnectionDirection, type ExtendedGraphClient, type Named, type Reach } from './providers/types.js';

const TRACKED = new Set<EntityType>(['file', 'module', 'dependency', 'model']);

/** Entities an answer names unless it is asked for more: the nearest. */
export const DEPENDENCE_SHOWN = 30;

/** What depends on an entity (`in`), or what it depends on (`out`). */
export interface Dependence {
  direction: ConnectionDirection;
  /** The entity it is answered for: the one asked about, or the file that holds it. */
  entity: Entity;
  /** Why that is not the one asked about, or why there is no answer. */
  notes: string[];
  /** How many it is connected to directly, */
  direct: number;
  /** and in all, through others. */
  all: number;
  /** Of these, how many of each kind, the most first. */
  by_type: Array<{ type: EntityType; count: number }>;
  /** The nearest, each with the steps to it: 1 is direct. */
  nearest: Array<{ entity: Entity; steps: number }>;
  /** The shortest way to the entity `to` asked for, from this one to it; null when none leads there. */
  chain?: Entity[] | null;
}

/** The entity whose dependence is recorded, and what was said about the choice. */
async function answeredFor(graph: ExtendedGraphClient, asked: Entity): Promise<{ entity: Entity; notes: string[]; recorded: boolean }> {
  if (TRACKED.has(asked.type)) return { entity: asked, notes: [], recorded: true };
  const file = (await graph.connections(asked.id, { direction: 'in', type: 'contains' }))[0]?.connections.find((c) => c.entity.type === 'file')?.entity;
  if (!file) {
    return { entity: asked, recorded: false, notes: [`${asked.name} is a ${asked.type}: what depends on it, and what it depends on, is not recorded in the graph (calls between functions are not in it), and no file contains it.`] };
  }
  return {
    entity: file,
    recorded: true,
    notes: [`${asked.name} is a ${asked.type}; calls between functions are not in the graph, so this answers for its file, ${file.qualified_name}. What holds for the file may not hold for this ${asked.type}.`],
  };
}

/** The shortest way from where a reach started to one of the entities it reached. */
function chainTo(reached: Reach, target: string): Entity[] | null {
  if (reached.hops[target] === undefined) return null;
  const byId = new Map(reached.entities.map((e) => [e.id, e]));
  const chain: Entity[] = [];
  for (let at: string | undefined = target; at !== undefined; at = reached.via[at]) {
    const entity = byId.get(at);
    if (entity) chain.unshift(entity);
  }
  return chain;
}

/**
 * What depends on an entity, directly or through others (`in`), or what it
 * depends on (`out`).
 *
 * @param asked - The entity.
 * @param options.to - Another entity: whether the first is connected to it, and by which shortest way.
 * @param options.limit - The nearest to name, at most.
 */
export async function dependence(graph: ExtendedGraphClient, asked: Entity, direction: ConnectionDirection, { to, limit = DEPENDENCE_SHOWN }: { to?: Entity; limit?: number } = {}): Promise<Dependence> {
  const [{ entity, notes, recorded }, other] = await Promise.all([answeredFor(graph, asked), to ? answeredFor(graph, to) : undefined]);
  const said = { direction, entity, notes: [...notes, ...(other?.notes ?? [])] };
  if (!recorded || other?.recorded === false) return { ...said, direct: 0, all: 0, by_type: [], nearest: [], ...(to ? { chain: null } : {}) };

  const reached = await graph.reach(entity.id, { direction, types: DEPENDENCE });
  const others = reached.entities.filter((e) => reached.hops[e.id] !== 0);
  const byType = new Map<EntityType, number>();
  for (const e of others) byType.set(e.type, (byType.get(e.type) ?? 0) + 1);
  return {
    ...said,
    direct: others.filter((e) => reached.hops[e.id] === 1).length,
    all: others.length,
    by_type: [...byType].sort(([, a], [, b]) => b - a).map(([type, count]) => ({ type, count })),
    nearest: others.slice(0, limit).map((e) => ({ entity: e, steps: reached.hops[e.id] ?? 0 })),
    ...(other ? { chain: chainTo(reached, other.entity.id) } : {}),
  };
}

/** Whether an answer says what is recorded, or only why nothing is. */
export const isRecorded = ({ entity }: Dependence): boolean => TRACKED.has(entity.type);

/** What to say when a word names no entity, or could mean several: the sentence, and those it could mean. */
export function unnamedWords(word: string, { candidates, more }: Named, find: string): { says: string; candidates: Entity[] } {
  return candidates.length === 0
    ? { says: `Entity not found: ${word}. Name it by its path, its qualified name or its id; ${find}.`, candidates }
    : { says: `"${word}" could be any of ${more ? 'more than ' : ''}${plural(candidates.length, 'entity', 'entities')}. Ask again with the qualified name or the id of one:`, candidates };
}
