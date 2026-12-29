/**
 * What is read of the whole graph (its figures, the map of the system) is
 * read once for as long as the graph stays as it is, and again when it
 * changed: whichever connection changed it, since an analysis writes from a
 * process of its own. A real graph file, open twice.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Entity, EntityType } from '@recurrsive/core';
import { createSqliteClient, type SqliteGraphClient } from '../../providers/sqlite.js';
import * as parts from '../../parts.js';

const at = '2026-12-29T00:00:00.000Z';
const file = (path: string): Entity => ({
  id: crypto.randomUUID(), type: 'file' as EntityType, name: path, qualified_name: path, description: '', source: 'engine:x', source_location: { file: path, start_line: 1, end_line: 9 },
  properties: { path, language: 'typescript', lines: 9, role: 'source' }, tags: [], created_at: at, updated_at: at, last_seen_at: at,
});

let dir = '';
let reader: SqliteGraphClient;
let writer: SqliteGraphClient;
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'whole-readings-'));
  const path = join(dir, 'graph.db');
  writer = await createSqliteClient({ path });
  await writer.syncSnapshot('engine:x', [file('api/a.ts'), file('web/b.ts')], []);
  reader = await createSqliteClient({ path });
});
afterEach(async () => {
  vi.restoreAllMocks();
  await reader.dispose();
  await writer.dispose();
  await rm(dir, { recursive: true, force: true });
});

const mapped = (map: parts.SystemMap): string[] => map.parts.map((part) => part.path).sort();

describe('a reading of the whole graph', () => {
  it('is made once while the graph stays as it is, each part of it on its own', async () => {
    const reading = vi.spyOn(parts, 'mapOf');
    expect(mapped(await reader.map())).toEqual(['api', 'web']);
    await reader.map();
    await reader.getStats();
    expect(reading).toHaveBeenCalledTimes(1);
    await reader.map('api');
    await reader.map('api');
    expect(reading).toHaveBeenCalledTimes(2);
  });

  it('is made again when another connection changed the graph, and when this one did', async () => {
    expect((await reader.getStats()).totalEntities).toBe(2);
    await writer.syncSnapshot('engine:x', [file('api/a.ts'), file('web/b.ts'), file('jobs/c.ts')], []);
    expect((await reader.getStats()).totalEntities).toBe(3);
    expect(mapped(await reader.map())).toEqual(['api', 'jobs', 'web']);
    await reader.upsertMany([file('docs/d.ts')], []);
    expect((await reader.getStats()).totalEntities).toBe(4);
    expect(mapped(await reader.map())).toEqual(['api', 'docs', 'jobs', 'web']);
  });

  it('is each caller\'s own', async () => {
    const first = await reader.map();
    first.parts.length = 0;
    expect(mapped(await reader.map())).toEqual(['api', 'web']);
  });

  it('is not kept without end: folders nobody has are asked for as often as anyone likes', async () => {
    const reading = vi.spyOn(parts, 'mapOf');
    for (let n = 0; n < 120; n++) await reader.map(`none-${n}`);
    await reader.map('none-119');
    expect(reading).toHaveBeenCalledTimes(120);
    await reader.map('none-0');
    expect(reading).toHaveBeenCalledTimes(121);
  });
});
