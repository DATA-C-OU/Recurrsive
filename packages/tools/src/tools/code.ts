/**
 * The code of a project as the Recurrsive server knows it: the parts it is
 * made of, and what each file, package and function is connected to.
 *
 * - `map_server_project` — the parts, what each imports of the others, and the circles
 * - `get_server_entity` — one file, function, package or model, and its connections
 * - `trace_server_entity` — what depends on it, or what it depends on
 */

import { z } from 'zod';
import { placeName, RelationTypeSchema, type Entity } from '@recurrsive/core';
import { circleWords, mapWords, type ConnectionGroup, type Dependence, type Part, type SystemMap } from '@recurrsive/graph';
import { apiErrorResult, apiGet } from '../api.js';
import { jsonResult } from './result.js';
import { defineTool, ofProject, type Toolbox } from './define.js';

const ENTITY = z.string().min(1).max(1000);
const NAMED = 'its path ("src/auth.ts"), its qualified name ("src/auth.ts#login"), its name when only one has it, or its id';

/** An entity where it is one of many: its name, kind and id. */
const inShort = (e: Entity) => ({ name: e.qualified_name, type: e.type, id: e.id });

const pathOf = (entity: string): string => `/api/v1/graph/entities/${encodeURIComponent(entity)}`;

/**
 * Put the tools that read a project's code and its connections in a box.
 *
 * @param box - Where they are put.
 */
export function registerCodeTools(box: Toolbox): void {
  defineTool(
    box,
    'map_server_project',
    ofProject('viewer'),
    'Get how a project on the Recurrsive server is made: its parts (its packages, or the folders of a single one) with what ' +
    'imports first, what each imports of the others and in how many files, how many open opportunities each holds, and the ' +
    'circles among them with the imports that close them. Read it before changing code you do not know.',
    { within: z.string().min(1).max(1000).optional().describe('A folder, by its path from the root of the project ("apps/server"): its own parts. Left out, the whole project') },
    async ({ within }) => {
      try {
        const map = await apiGet<Omit<SystemMap, 'parts'> & { parts: Array<Part & { open: number }> }>(`/api/v1/graph/map${within === undefined ? '' : `?within=${encodeURIComponent(within)}`}`);
        const open = new Map(map.parts.map((p) => [p.path, p.open]));
        return jsonResult({
          parts: mapWords(map).map((p) => ({ ...p, open_opportunities: open.get(p.path) ?? 0 })),
          circles: map.circles,
          closed_by: circleWords(map),
          files_not_read: map.unread,
        });
      } catch (error) {
        return apiErrorResult(error, 'map the project');
      }
    },
    ({ within }) => (within ? `The map of ${within}` : 'The map of the code'),
  );

  defineTool(
    box,
    'get_server_entity',
    ofProject('viewer'),
    'Get one entity of a project\'s code on the Recurrsive server (a file, function, class, endpoint, package, model): where it is, ' +
    'what is known of it, and what it is connected to, a kind at a time ("Imported by", "Contains"), each with how many there are and a page of them.',
    {
      entity: ENTITY.describe(`Which: ${NAMED}`),
      direction: z.enum(['out', 'in']).optional().describe('Only connections from it ("out": what it imports, contains) or to it ("in": what imports it)'),
      relationship: RelationTypeSchema.optional().describe('Only connections of this kind'),
      limit: z.number().int().min(1).max(200).optional().describe('Of each kind, at most (default 20)'),
      offset: z.number().int().min(0).optional().describe('Of each kind, to skip first (default 0)'),
    },
    async ({ entity: word, direction, relationship, limit, offset }) => {
      const params = new URLSearchParams({ limit: String(limit ?? 20), offset: String(offset ?? 0), ...(direction ? { direction } : {}), ...(relationship ? { type: relationship } : {}) });
      try {
        const [{ entity }, connections] = await Promise.all([
          apiGet<{ entity: Entity }>(pathOf(word)),
          apiGet<ConnectionGroup[]>(`${pathOf(word)}/connections?${params.toString()}`),
        ]);
        const { source_location: place } = entity;
        return jsonResult({
          ...inShort(entity),
          at: place?.file ? placeName({ ...place, file: place.file }) : null,
          ...(entity.description ? { description: entity.description } : {}),
          properties: entity.properties,
          connections: connections.map((g) => ({ kind: g.label, direction: g.direction, relationship: g.type, total: g.total, with: g.connections.map((c) => inShort(c.entity)) })),
        });
      } catch (error) {
        return apiErrorResult(error, `get ${word}`);
      }
    },
    ({ entity }) => `What ${entity} is connected to`,
  );

  defineTool(
    box,
    'trace_server_entity',
    ofProject('viewer'),
    'Follow what depends on an entity of a project\'s code on the Recurrsive server, directly and through others: what a change of it ' +
    'could affect (`direction` "in", the default); or what it depends on ("out"). Says how many, of which kinds, and the nearest. ' +
    'With `to`, whether one leads to the other and by which shortest chain. Imports, package dependencies and model use are followed; ' +
    'calls are not, so a function is answered for its file, and the answer says so.',
    {
      entity: ENTITY.describe(`From which: ${NAMED}`),
      direction: z.enum(['in', 'out']).optional().describe('"in": what depends on it (default). "out": what it depends on'),
      to: ENTITY.optional().describe('Another entity, named the same way: the shortest chain to it'),
      limit: z.number().int().min(1).max(500).optional().describe('The nearest to name, at most (default 30)'),
    },
    async ({ entity: word, direction, to, limit }) => {
      const params = new URLSearchParams({ direction: direction ?? 'in', ...(to ? { to } : {}), ...(limit ? { limit: String(limit) } : {}) });
      try {
        const { entity, notes, nearest, chain, ...counts } = await apiGet<Dependence>(`${pathOf(word)}/dependence?${params.toString()}`);
        return jsonResult({
          of: inShort(entity),
          ...(notes.length > 0 ? { notes } : {}),
          ...counts,
          nearest: nearest.map((n) => ({ ...inShort(n.entity), steps: n.steps })),
          ...(chain === undefined ? {} : { chain: chain?.map(inShort) ?? null }),
        });
      } catch (error) {
        return apiErrorResult(error, `follow what ${direction === 'out' ? `${word} depends on` : `depends on ${word}`}`);
      }
    },
    ({ entity, direction, to }) => (to ? `The way from ${entity} to ${to}` : direction === 'out' ? `What ${entity} depends on` : `What depends on ${entity}`),
  );
}
