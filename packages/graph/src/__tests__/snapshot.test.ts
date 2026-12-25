/**
 * The graph as one file to take away: the whole of it as JSON, and as
 * GraphML for the tools that draw and query graphs, on a real SQLite graph.
 */

import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { VERSION, type Entity, type EntityType, type Relationship } from '@recurrsive/core';
import { createSqliteClient, type SqliteGraphClient } from '../providers/sqlite.js';
import type { ExtendedGraphClient } from '../providers/types.js';
import { graphExportFormatOf, GRAPH_EXPORT_FILE_TYPES, GRAPH_EXPORT_FORMATS, type GraphExportFormat, type GraphSnapshot } from '../snapshot.js';

const at = '2026-12-01T00:00:00.000Z';

function entity(name: string, type: EntityType = 'function'): Entity {
  return {
    id: crypto.randomUUID(), type, name, qualified_name: `src/app.ts:${name}`, source: 'test',
    source_location: { file: 'src/app.ts', start_line: 1, end_line: 2 },
    properties: { exported: true, params: ['a', 'b'] }, tags: ['fixture'],
    created_at: at, updated_at: at, last_seen_at: at,
  };
}

function relationship(from: Entity, to: Entity, type: Relationship['type'] = 'calls'): Relationship {
  return { id: crypto.randomUUID(), type, source_id: from.id, target_id: to.id, properties: { line: 3 }, confidence: 1, source: 'test', created_at: at, updated_at: at };
}

/** The whole file, its pieces joined. */
async function written(graph: ExtendedGraphClient, project: string, format: GraphExportFormat): Promise<string> {
  let text = '';
  for await (const piece of graph.export(project, format)) text += piece;
  return text;
}

describe('a graph as a file', () => {
  let source: SqliteGraphClient;
  const file = entity('app.ts', 'file');
  const a = entity('a');
  const b = entity('b');
  const rels = [relationship(file, a, 'contains'), relationship(file, b, 'contains'), relationship(a, b)];

  beforeEach(async () => {
    source = await createSqliteClient({ path: ':memory:' }, true);
    await source.upsertMany([a, file, b], rels);
  });

  afterEach(async () => {
    await source.dispose();
  });

  it('holds the whole graph as JSON, with counts of what it holds', async () => {
    const text = await written(source, 'sample', 'json');
    expect(text.endsWith('}\n')).toBe(true);
    const snapshot = JSON.parse(text) as GraphSnapshot;
    expect(snapshot).toMatchObject({ version: VERSION, project: 'sample' });
    expect(new Date(snapshot.exported_at).toISOString()).toBe(snapshot.exported_at);
    expect(snapshot.entities).toHaveLength(3);
    expect(snapshot.entities).toEqual(expect.arrayContaining([a, b, file])); // whole records: properties and tags as objects, not JSON text
    expect(snapshot.relationships).toEqual(rels);
    expect(snapshot.stats).toEqual({
      entity_count: 3, relationship_count: 3,
      entity_types: { function: 2, file: 1 },
      relationship_types: { contains: 2, calls: 1 },
    });
    expect(Object.keys(snapshot.stats.entity_types)).toEqual(['function', 'file']); // most first
    // A record is a line, so two exports can be compared line by line
    expect(text.split('\n').filter((line) => line.startsWith('{"id":'))).toHaveLength(6);
  });

  it('is a file of no entities when the graph holds none', async () => {
    const empty = await createSqliteClient({ path: ':memory:' });
    expect(JSON.parse(await written(empty, 'empty', 'json'))).toMatchObject({ project: 'empty', entities: [], relationships: [], stats: { entity_count: 0 } });
    expect(await written(empty, 'empty', 'graphml')).toContain('<graph id="empty" edgedefault="directed">\n  </graph>');
    await empty.dispose();
  });

  it('is written as GraphML: a node for each entity with what a graph tool shows, an edge for each relationship', async () => {
    const text = await written(source, 'sample', 'graphml');
    expect(text.split('\n').slice(0, 2)).toEqual(['<?xml version="1.0" encoding="UTF-8"?>', '<graphml xmlns="http://graphml.graphdrawing.org/xmlns">']);
    expect(text).toContain('<key id="name" for="node" attr.name="name" attr.type="string"/>');
    expect(text).toContain('<key id="relation" for="edge" attr.name="type" attr.type="string"/>');
    expect(text).toContain('<graph id="sample" edgedefault="directed">');
    expect(text.match(/<node id="/g)).toHaveLength(3);
    expect(text.match(/<edge id="/g)).toHaveLength(3);
    // A node says its name, its type, where it is named and its file; an edge says what joins which two
    expect(text).toContain([`    <node id="${a.id}">`, '      <data key="name">a</data>', '      <data key="type">function</data>', '      <data key="qualified_name">src/app.ts:a</data>', '      <data key="file">src/app.ts</data>', '    </node>'].join('\n'));
    expect(text).toContain(`<edge id="${rels[2]!.id}" source="${a.id}" target="${b.id}"><data key="relation">calls</data></edge>`);
    // Every edge joins two nodes of the file
    const nodes = new Set([...text.matchAll(/<node id="([^"]+)"/g)].map((m) => m[1]));
    for (const m of text.matchAll(/<edge id="[^"]+" source="([^"]+)" target="([^"]+)"/g)) expect(nodes.has(m[1]) && nodes.has(m[2])).toBe(true);
    expect(text.trimEnd().endsWith('</graphml>')).toBe(true);
  });

  it('writes names as XML holds them: markup in a name is text, and what XML cannot hold is left out', async () => {
    const odd = { ...entity('odd'), name: 'a<b> & "c" \'d\'\u0001\u0000', qualified_name: 'src/<gen>.ts:odd' };
    await source.upsertMany([odd], []);
    const text = await written(source, 'R&D <"sample">', 'graphml');
    expect(text).toContain('<data key="name">a&lt;b&gt; &amp; &quot;c&quot; &apos;d&apos;</data>');
    expect(text).toContain('<data key="qualified_name">src/&lt;gen&gt;.ts:odd</data>');
    expect(text).toContain('<graph id="R&amp;D &lt;&quot;sample&quot;&gt;" edgedefault="directed">');
    // No raw markup or control character from a name reaches the file
    expect(text).not.toMatch(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/);
    expect(text).not.toContain('a<b>');
  });

  it('leaves out what an entity does not have, never an empty value', async () => {
    const bare = { ...entity('bare'), source_location: undefined };
    await source.upsertMany([bare], []);
    const text = await written(source, 'sample', 'graphml');
    const node = text.slice(text.indexOf(`<node id="${bare.id}">`), text.indexOf('</node>', text.indexOf(`<node id="${bare.id}">`)));
    expect(node).toContain('<data key="name">bare</data>');
    expect(node).not.toContain('key="file"');
  });

  it('names its formats, and how each is served and saved', () => {
    expect([...GRAPH_EXPORT_FORMATS]).toEqual(['json', 'graphml']);
    expect(graphExportFormatOf('GraphML')).toBe('graphml');
    expect(graphExportFormatOf('json')).toBe('json');
    expect(graphExportFormatOf('csv')).toBeNull();
    expect(GRAPH_EXPORT_FILE_TYPES.graphml).toEqual({ extension: 'graphml', contentType: 'application/xml; charset=utf-8' });
    expect(GRAPH_EXPORT_FILE_TYPES.json.extension).toBe('json');
  });
});
