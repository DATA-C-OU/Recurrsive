/**
 * @module Graph API
 *
 * Knowledge graph built by the analysis engine.
 */

import { apiFetch, apiFetchPage, query, seg, type Page } from './client';
import { withProject } from '../project-selection';

export interface GraphStats {
  total_entities: number;
  total_relationships: number;
  entities_by_type: Record<string, number>;
  relationships_by_type: Record<string, number>;
}

export interface GraphEntity {
  id: string;
  name: string;
  type: string;
  qualified_name?: string;
  source?: string;
  source_location?: { file?: string; start_line?: number; end_line?: number };
  properties?: Record<string, unknown>;
  /** In a listing: how many entities depend on it directly (import it, need it, call it as their model). */
  dependents?: number;
  tags?: string[];
  created_at?: string;
  updated_at?: string;
}

export interface GraphRelationship {
  id: string;
  type: string;
  source_id: string;
  target_id: string;
  properties?: Record<string, unknown>;
  confidence?: number;
  source?: string;
}

/** An entity's relationships of one kind (one type, one way): how many there are, and a page of them with the entity at the other end. */
export interface GraphConnections {
  direction: 'out' | 'in';
  type: string;
  /** What they are in words, said from the entity: "Imports", "Imported by". */
  label: string;
  total: number;
  connections: Array<{ relationship: GraphRelationship; entity: GraphEntity }>;
}

/** One part of a system: a package, or a folder of a project that is one package. */
export interface SystemPart {
  /** Where it is: a directory, or `directory/*` for what is left of one whose larger folders are parts of their own. */
  path: string;
  /** The package's name, when the part is one. */
  package?: string;
  files: number;
  lines: number;
  languages: string[];
  /** The folders in it: with any, it can be mapped by itself. */
  folders: number;
  /** Its place from the top: what imports it stands above. */
  layer: number;
  /** Of a folder's map: a part outside the folder. */
  outside?: true;
  /** The open opportunities with a place in it. */
  open: number;
}

/** One part importing another. */
export interface PartUse {
  from: string;
  to: string;
  /** How many of its files do. */
  files: number;
  /** Those files, the first ten by name, each with what it imports there. */
  by: Array<{ file: string; imports: string }>;
  /** It goes against the order the other imports give, and closes a circle. */
  against?: true;
}

/** The parts of a system and what they import of each other. */
export interface SystemMap {
  within: string | null;
  parts: SystemPart[];
  uses: PartUse[];
  /** The parts that import each other round in a circle. */
  circles: string[][];
  /** Source files in languages whose imports are not read: on no map. */
  unread: number;
}

/** The formats the whole graph is offered in: everything the graph holds, or what graph tools read. */
export const GRAPH_EXPORT_FORMATS = [
  { format: 'json', label: 'JSON', about: 'Every entity and relationship, as the graph holds them.' },
  { format: 'graphml', label: 'GraphML', about: 'For tools that draw and query graphs (Gephi, yEd, Cytoscape).' },
] as const;
export type GraphExportFormat = (typeof GRAPH_EXPORT_FORMATS)[number]['format'];

/**
 * URL of `GET /api/v1/graph/export/:format` for the selected project (opened
 * as a download through the proxy, so it carries the project itself).
 */
export function graphExportUrl(format: GraphExportFormat): string {
  return withProject(`/api/v1/graph/export/${seg(format)}`);
}

/** `GET /api/v1/graph/map` — the parts of the project, or of one folder of it, and what they import of each other. */
export async function getSystemMap(within?: string): Promise<SystemMap> {
  return apiFetch<SystemMap>(`/api/v1/graph/map${query({ within })}`);
}

/** `GET /api/v1/graph/stats` */
export function getGraphStats(): Promise<GraphStats> {
  return apiFetch<GraphStats>('/api/v1/graph/stats');
}

/** `GET /api/v1/graph/entities` — a page of the entities, optionally of one type, with how many there are in all. */
export function getGraphEntities(params: { type?: string; limit?: number; offset?: number } = {}): Promise<Page<GraphEntity>> {
  return apiFetchPage<GraphEntity>(`/api/v1/graph/entities${query({ ...params })}`);
}

/** `GET /api/v1/graph/search` — entities whose name, qualified name or description contains a term of the query, the closest first. */
export async function searchGraphEntities(q: string, params: { type?: string; limit?: number } = {}): Promise<GraphEntity[]> {
  return (await apiFetchPage<GraphEntity>(`/api/v1/graph/search${query({ q, ...params })}`)).data;
}

/** `GET /api/v1/graph/entities/:id` — the entity and what it is connected to: the first of each kind, and how many there are. */
export function getEntity(id: string): Promise<{ entity: GraphEntity; connections: GraphConnections[] }> {
  return apiFetch(`/api/v1/graph/entities/${seg(id)}`);
}

/** `GET /api/v1/graph/entities/:id/connections` — a page of an entity's connections, of one kind or of each. */
export function getEntityConnections(
  id: string,
  params: { direction?: 'out' | 'in'; type?: string; limit?: number; offset?: number } = {},
): Promise<GraphConnections[]> {
  return apiFetch(`/api/v1/graph/entities/${seg(id)}/connections${query({ ...params })}`);
}
