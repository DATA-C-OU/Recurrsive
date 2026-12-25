/**
 * A knowledge graph as one file to take away: the whole of it as JSON
 * (every entity and relationship as the graph holds them), or as GraphML
 * for the tools that draw and query graphs (Gephi, yEd, Cytoscape,
 * NetworkX). One definition for every surface that offers the download
 * (the server's route, the CLI's `graph --export`), so each writes the
 * same file.
 *
 * It is written a piece at a time, as its rows are read: a graph of any size
 * takes the memory of one piece, never of the whole file.
 *
 * Nothing reads such a file back into a graph: a graph is what an analysis
 * found, and an analysis is its one source.
 */

import { VERSION, type Entity, type Relationship } from '@recurrsive/core';

/** What opens the file: which graph it is, and how much of what it holds. */
export interface GraphFileHead {
  /** The Recurrsive version that wrote it. */
  version: string;
  /** When it was exported (ISO 8601). */
  exported_at: string;
  /** The project the graph describes, as the surface that exported it names it. */
  project: string;
  /** Counts of what the file holds, by type the most first. */
  stats: {
    entity_count: number;
    relationship_count: number;
    entity_types: Record<string, number>;
    relationship_types: Record<string, number>;
  };
}

/** The file as JSON. */
export interface GraphSnapshot extends GraphFileHead {
  entities: Entity[];
  relationships: Relationship[];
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

/** Text that XML holds as it is: no markup, no quote, no control character. */
const PLAIN = /^[ !#-%(-;=?-\ufffd]*$/;

/** Text as XML holds it, in an attribute or between tags; what XML 1.0 cannot hold at all (control characters) is left out. */
function xml(text: string): string {
  if (PLAIN.test(text)) return text;
  let out = '';
  for (const ch of text) {
    const code = ch.codePointAt(0) ?? 0;
    if (code < 0x20 && code !== 0x09 && code !== 0x0a && code !== 0x0d) continue;
    if (code === 0xfffe || code === 0xffff) continue;
    out += ch === '&' ? '&amp;' : ch === '<' ? '&lt;' : ch === '>' ? '&gt;' : ch === '"' ? '&quot;' : ch === "'" ? '&apos;' : ch;
  }
  return out;
}

/** How a format writes the file: what opens it, each entity, what stands between the two, each relationship, what closes it. */
interface FileFormat {
  open(head: GraphFileHead): string;
  entity(entity: Entity, first: boolean): string;
  between: string;
  relationship(relationship: Relationship, first: boolean): string;
  close: string;
}

/** A record of a JSON list, on a line of its own. */
const listed = (record: Entity | Relationship, first: boolean): string => `${first ? '' : ','}\n${JSON.stringify(record)}`;

/** What GraphML says of each node: the fields a graph tool can show, color and filter by. */
const NODE_KEYS = ['name', 'type', 'qualified_name', 'file'] as const;

const FORMATS: Readonly<Record<GraphExportFormat, FileFormat>> = {
  json: {
    // The head's own text without its closing brace: the two lists go on from it
    open: (head) => `${JSON.stringify(head, null, 2).slice(0, -2)},\n  "entities": [`,
    entity: listed,
    between: '\n  ],\n  "relationships": [',
    relationship: listed,
    close: '\n  ]\n}\n',
  },
  graphml: {
    open: (head) => [
      '<?xml version="1.0" encoding="UTF-8"?>',
      '<graphml xmlns="http://graphml.graphdrawing.org/xmlns">',
      ...NODE_KEYS.map((key) => `  <key id="${key}" for="node" attr.name="${key}" attr.type="string"/>`),
      '  <key id="relation" for="edge" attr.name="type" attr.type="string"/>',
      `  <graph id="${xml(head.project)}" edgedefault="directed">`,
      '',
    ].join('\n'),
    entity: (e) => {
      const said: Record<(typeof NODE_KEYS)[number], string | undefined> = { name: e.name, type: e.type, qualified_name: e.qualified_name, file: e.source_location?.file };
      const data = NODE_KEYS.flatMap((key) => (said[key] ? [`      <data key="${key}">${xml(said[key])}</data>\n`] : []));
      return `    <node id="${xml(e.id)}">\n${data.join('')}    </node>\n`;
    },
    between: '',
    relationship: (r) => `    <edge id="${xml(r.id)}" source="${xml(r.source_id)}" target="${xml(r.target_id)}"><data key="relation">${xml(r.type)}</data></edge>\n`,
    close: '  </graph>\n</graphml>\n',
  },
};

/** The characters of one piece, about: enough that a large file is not thousands of them, little enough to hold. */
const PIECE = 256 * 1024;

/** Counts by type, the most first. */
const mostFirst = (counts: Record<string, number>): Record<string, number> => Object.fromEntries(Object.entries(counts).sort(([, a], [, b]) => b - a));

/**
 * A graph as the text of one format, a piece at a time: its rows are taken
 * as they are written, so whoever reads the file slowly reads the graph
 * slowly, and nothing is held.
 */
export function* graphFile(
  project: string, format: GraphExportFormat, stats: GraphFileHead['stats'], entities: Iterable<Entity>, relationships: Iterable<Relationship>,
): Generator<string, void, undefined> {
  const write = FORMATS[format];
  let piece = write.open({
    version: VERSION, exported_at: new Date().toISOString(), project,
    stats: { ...stats, entity_types: mostFirst(stats.entity_types), relationship_types: mostFirst(stats.relationship_types) },
  });
  let first = true;
  for (const entity of entities) {
    piece += write.entity(entity, first);
    first = false;
    if (piece.length >= PIECE) { yield piece; piece = ''; }
  }
  piece += write.between;
  first = true;
  for (const relationship of relationships) {
    piece += write.relationship(relationship, first);
    first = false;
    if (piece.length >= PIECE) { yield piece; piece = ''; }
  }
  yield piece + write.close;
}
