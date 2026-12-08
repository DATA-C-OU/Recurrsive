/**
 * A knowledge graph as one portable JSON document: written by an export,
 * read back by an import. One definition for every surface (the server's
 * routes, the CLI's `snapshot` commands, the MCP tools), so a file one of
 * them wrote is a file each of them reads, under the same checks.
 */

import { EntitySchema, RelationshipSchema, VERSION, type Entity, type Relationship } from '@recurrsive/core';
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

/** Entities, and relationships, one import may hold: each is validated and written in one transaction. */
export const MAX_SNAPSHOT_RECORDS = 200_000;

/** Why a document was not imported. Nothing is written when one is returned. */
export interface SnapshotRefusal {
  /** `not_a_snapshot`: no entity and relationship lists. `too_large`: more records than one import holds. `invalid_record`: a record that does not match the graph's schema. */
  code: 'not_a_snapshot' | 'too_large' | 'invalid_record';
  message: string;
}

/** What an import wrote, and where the document says it came from. */
export interface SnapshotImport {
  entities: number;
  relationships: number;
  source_version: string;
  source_project: string;
  exported_at: string;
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

const text = (v: unknown): string => (typeof v === 'string' && v.length > 0 ? v : 'unknown');
const count = (n: number): string => n.toLocaleString('en-US');

/**
 * Check a parsed document as a snapshot: its lists, their size, and every
 * record against the graph's schema. The records come back as the schema
 * read them, so nothing unchecked reaches the graph.
 */
export function readGraphSnapshot(data: unknown): { entities: Entity[]; relationships: Relationship[]; source: Pick<SnapshotImport, 'source_version' | 'source_project' | 'exported_at'> } | SnapshotRefusal {
  const doc = data !== null && typeof data === 'object' ? (data as Record<string, unknown>) : {};
  const rawEntities = doc['entities'];
  const rawRelationships = doc['relationships'];
  if (!Array.isArray(rawEntities) || !Array.isArray(rawRelationships)) {
    return { code: 'not_a_snapshot', message: 'Not a snapshot: it must hold an "entities" list and a "relationships" list.' };
  }
  if (rawEntities.length > MAX_SNAPSHOT_RECORDS || rawRelationships.length > MAX_SNAPSHOT_RECORDS) {
    return {
      code: 'too_large',
      message: `A snapshot import holds at most ${count(MAX_SNAPSHOT_RECORDS)} entities and ${count(MAX_SNAPSHOT_RECORDS)} relationships; this one has ${count(rawEntities.length)} and ${count(rawRelationships.length)}.`,
    };
  }
  const entities: Entity[] = [];
  for (const [i, raw] of rawEntities.entries()) {
    const parsed = EntitySchema.safeParse(raw);
    if (!parsed.success) return { code: 'invalid_record', message: `entities[${i}] does not match the entity schema. Nothing was imported.` };
    entities.push(parsed.data);
  }
  const relationships: Relationship[] = [];
  for (const [i, raw] of rawRelationships.entries()) {
    const parsed = RelationshipSchema.safeParse(raw);
    if (!parsed.success) return { code: 'invalid_record', message: `relationships[${i}] does not match the relationship schema. Nothing was imported.` };
    relationships.push(parsed.data);
  }
  return {
    entities,
    relationships,
    source: { source_version: text(doc['version']), source_project: text(doc['project']), exported_at: text(doc['exported_at']) },
  };
}

/** Whether an import was refused (nothing written) rather than done. */
export function isSnapshotRefusal(result: SnapshotImport | SnapshotRefusal): result is SnapshotRefusal {
  return 'code' in result;
}

/**
 * Import a parsed document into the graph: checked whole first, then written
 * in one transaction, so a snapshot is imported whole or not at all. Records
 * are upserted by id; what the graph already holds beside them stays.
 */
export async function importGraphSnapshot(graph: ExtendedGraphClient, data: unknown): Promise<SnapshotImport | SnapshotRefusal> {
  const read = readGraphSnapshot(data);
  if ('code' in read) return read;
  const written = await graph.upsertMany(read.entities, read.relationships);
  return { entities: written.entities, relationships: written.relationships, ...read.source };
}
