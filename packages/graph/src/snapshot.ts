/**
 * A knowledge graph as one document to take away: the whole of it as JSON
 * (every entity and relationship as the graph holds them), or as GraphML
 * for the tools that draw and query graphs (Gephi, yEd, Cytoscape,
 * NetworkX). One definition for every surface that offers the download
 * (the server's route, the CLI's `graph --export`), so each writes the
 * same file.
 *
 * Nothing reads such a file back into a graph: a graph is what an analysis
 * found, and an analysis is its one source.
 */

import { VERSION, type Entity, type Relationship } from '@recurrsive/core';
import type { ExtendedGraphClient } from './providers/types.js';

/** The file an export writes. */
export interface GraphSnapshot {
  /** The Recurrsive version that wrote it. */
  version: string;
  /** When it was exported (ISO 8601). */
  exported_at: string;
  /** The project the graph describes, as the surface that exported it names it. */
  project: string;
  entities: Entity[];
  relationships: Relationship[];
  /** Counts of what the file holds. */
  stats: {
    entity_count: number;
    relationship_count: number;
    entity_types: Record<string, number>;
    relationship_types: Record<string, number>;
  };
}

function countBy(items: ReadonlyArray<{ type: string }>): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const i of items) counts[i.type] = (counts[i.type] ?? 0) + 1;
  return Object.fromEntries(Object.entries(counts).sort(([, a], [, b]) => b - a));
}

/** The whole graph as a snapshot: two queries, in the order the graph stores them. */
export async function exportGraphSnapshot(graph: ExtendedGraphClient, project: string): Promise<GraphSnapshot> {
  const entities = await graph.getEntities();
  const relationships = (await graph.listRelationships()).data;
  return {
    version: VERSION,
    exported_at: new Date().toISOString(),
    project,
    entities,
    relationships,
    stats: {
      entity_count: entities.length,
      relationship_count: relationships.length,
      entity_types: countBy(entities),
      relationship_types: countBy(relationships),
    },
  };
}

/** The formats a graph is offered in. */
export const GRAPH_EXPORT_FORMATS = ['json', 'graphml'] as const;
export type GraphExportFormat = (typeof GRAPH_EXPORT_FORMATS)[number];

/** How each format is served and saved. */
export const GRAPH_EXPORT_FILE_TYPES = {
  json: { extension: 'json', contentType: 'application/json; charset=utf-8' },
  graphml: { extension: 'graphml', contentType: 'application/xml; charset=utf-8' },
} as const satisfies Record<GraphExportFormat, { extension: string; contentType: string }>;

/** The format a name asks for, or null when it is not one. */
export function graphExportFormatOf(value: string): GraphExportFormat | null {
  return GRAPH_EXPORT_FORMATS.find((f) => f === value.toLowerCase()) ?? null;
}

/** Text as XML holds it, in an attribute or between tags; what XML 1.0 cannot hold at all (control characters) is left out. */
function xml(text: string): string {
  let out = '';
  for (const ch of text) {
    const code = ch.codePointAt(0) ?? 0;
    if (code < 0x20 && code !== 0x09 && code !== 0x0a && code !== 0x0d) continue;
    if (code === 0xfffe || code === 0xffff) continue;
    out += ch === '&' ? '&amp;' : ch === '<' ? '&lt;' : ch === '>' ? '&gt;' : ch === '"' ? '&quot;' : ch === "'" ? '&apos;' : ch;
  }
  return out;
}

/** What GraphML says of each node and edge: the fields a graph tool can show, color and filter by. */
const NODE_KEYS = ['name', 'type', 'qualified_name', 'file'] as const;

function graphml(snapshot: GraphSnapshot): string {
  const lines = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<graphml xmlns="http://graphml.graphdrawing.org/xmlns">',
    ...NODE_KEYS.map((key) => `  <key id="${key}" for="node" attr.name="${key}" attr.type="string"/>`),
    '  <key id="relation" for="edge" attr.name="type" attr.type="string"/>',
    `  <graph id="${xml(snapshot.project)}" edgedefault="directed">`,
  ];
  for (const e of snapshot.entities) {
    const said: Record<(typeof NODE_KEYS)[number], string | undefined> = { name: e.name, type: e.type, qualified_name: e.qualified_name, file: e.source_location?.file };
    lines.push(`    <node id="${xml(e.id)}">`);
    for (const key of NODE_KEYS) {
      const value = said[key];
      if (value) lines.push(`      <data key="${key}">${xml(value)}</data>`);
    }
    lines.push('    </node>');
  }
  for (const r of snapshot.relationships) {
    lines.push(`    <edge id="${xml(r.id)}" source="${xml(r.source_id)}" target="${xml(r.target_id)}"><data key="relation">${xml(r.type)}</data></edge>`);
  }
  lines.push('  </graph>', '</graphml>', '');
  return lines.join('\n');
}

/** A snapshot as the text of one format: JSON holds everything, GraphML what a graph tool reads. */
export function renderGraphExport(snapshot: GraphSnapshot, format: GraphExportFormat): string {
  return format === 'graphml' ? graphml(snapshot) : `${JSON.stringify(snapshot, null, 2)}\n`;
}
