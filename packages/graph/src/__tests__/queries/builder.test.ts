/**
 * @module __tests__/queries/builder
 *
 * Every query builder is executed against a real SQLite graph seeded with a
 * small known topology, and the returned rows are checked.
 *
 *   repo ─contains→ file ─contains→ main, helper, unused, cycleA, cycleB
 *   main ─calls→ helper ─calls→ leaf (leaf is outside the repo)
 *   cycleA ─imports→ cycleB ─imports→ cycleA
 *   agent ─has_prompt→ prompt;  agent ─uses_model→ model
 */

import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import type { Entity, EntityType, Relationship, RelationType } from '@recurrsive/core';
import { createSqliteClient, type SqliteGraphClient } from '../../providers/sqlite.js';
import { findDependencyTree, type ParameterizedQuery } from '../../queries/builders.js';

const now = '2026-11-27T00:00:00.000Z';
let n = 0;
const id = () => `00000000-0000-4000-8000-${String(++n).padStart(12, '0')}`;

function entity(type: EntityType, name: string): Entity {
  return {
    id: id(), type, name, qualified_name: `src/app.ts:${name}`, description: '', source: 'test',
    source_location: { file: 'src/app.ts', start_line: 1 }, properties: {}, tags: [],
    created_at: now, updated_at: now, last_seen_at: now,
  };
}

function rel(type: RelationType, source: Entity, target: Entity): Relationship {
  return { id: id(), type, source_id: source.id, target_id: target.id, properties: {}, confidence: 1, source: 'test', created_at: now, updated_at: now };
}

const repo = entity('repository', 'repo');
const file = entity('file', 'app.ts');
const main = entity('function', 'main');
const helper = entity('function', 'helper');
const unused = entity('function', 'unused');
const leaf = entity('function', 'leaf');
const cycleA = entity('module', 'cycleA');
const cycleB = entity('module', 'cycleB');
const agent = entity('agent', 'supportAgent');
const prompt = entity('prompt', 'systemPrompt');
const model = entity('model', 'gpt-4o');

let client: SqliteGraphClient;
const run = async (q: ParameterizedQuery) => (await client.query(q.sql, q.params)) as Array<Record<string, unknown>>;
const names = (rows: Array<Record<string, unknown>>) => rows.map((r) => r['name']).sort();

beforeAll(async () => {
  client = await createSqliteClient({ path: ':memory:' }, true);
  for (const e of [repo, file, main, helper, unused, leaf, cycleA, cycleB, agent, prompt, model]) await client.upsertEntity(e);
  for (const r of [
    rel('contains', repo, file),
    ...[main, helper, unused, cycleA, cycleB].map((e) => rel('contains', file, e)),
    rel('calls', main, helper),
    rel('calls', helper, leaf),
    rel('imports', cycleA, cycleB),
    rel('imports', cycleB, cycleA),
    rel('has_prompt', agent, prompt),
    rel('uses_model', agent, model),
  ]) await client.upsertRelationship(r);
});

afterAll(async () => {
  await client.dispose();
});

describe('the dependency query on a real SQLite graph', () => {
  it('findDependencyTree walks dependency edges without looping on cycles', async () => {
    expect(names(await run(findDependencyTree(cycleA.id)))).toEqual(['cycleA', 'cycleB']);
  });

  it('query() accepts named parameters too', async () => {
    const rows = (await client.query('SELECT name FROM entities WHERE type = $type ORDER BY name', { type: 'module' })) as Array<{ name: string }>;
    expect(rows.map((r) => r.name)).toEqual(['cycleA', 'cycleB']);
  });
});
