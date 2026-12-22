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

/** `GET /api/v1/graph/entities/:id` — the entity and its relationships. */
export function getEntityWithRelationships(id: string): Promise<{ entity: GraphEntity; relationships: GraphRelationship[] }> {
  return apiFetch(`/api/v1/graph/entities/${seg(id)}`);
}

/** `GET /api/v1/graph/entities/:id/neighbors` — the entity and the entities it is connected to. */
export function getEntityNeighbors(id: string): Promise<{ center: GraphEntity; entities: GraphEntity[]; relationships?: GraphRelationship[] }> {
  return apiFetch(`/api/v1/graph/entities/${seg(id)}/neighbors`);
}
