/**
 * The local tools and resources on a real analysis (no mocks): a real MCP
 * client drives the server over an in-memory transport, `analyze_here`
 * runs the shared engine on a copy of the engine's sample app, and the other
 * local tools read that run. No server is involved.
 */

import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { execFileSync } from 'node:child_process';
import { cp, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { createServer as createHttpServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { Client, InMemoryTransport } from '@modelcontextprotocol/client';
import { PRODUCT, plural, VERSION, type GateVerdict } from '#core';
import { analyzeProject, describeGateRules, describeGateVerdict, evaluateGate, FINDINGS_FILTERS, findingsWhere, projectInbox, scoreFindings, type ProjectInbox } from '#engine';
import { generateReport } from '#presentation';
import { createServer } from '../server.js';
import { state } from '../state.js';
import { HEALTH_DIMENSIONS } from '#engine';

const FIXTURE = resolve(__dirname, '../../../../packages/engine/src/__tests__/fixtures/sample-app');

let client: Client;
let dir: string;

async function callTool(name: string, args: Record<string, unknown> = {}): Promise<{ text: string; isError: boolean }> {
  const result = await client.callTool({ name, arguments: args });
  return { text: (result.content as Array<{ text: string }>)[0]!.text, isError: result.isError === true };
}

beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), 'mcp-local-'));
  await cp(FIXTURE, dir, { recursive: true });
  const server = createServer();
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  await server.connect(serverTransport);
  client = new Client({ name: 'local-tools-test', version: '1.0.0' });
  await client.connect(clientTransport);
}, 30_000);

afterAll(async () => {
  await client.close();
  await state.dispose();
  await rm(dir, { recursive: true, force: true });
});

describe('local tools on a real analysis', () => {
  it('analyze_here runs the shared engine: the same findings and opportunities as analyzeProject()', async () => {
    const { text, isError } = await callTool('analyze_here', { path: dir });
    expect(isError, text).toBe(false);
    const run = await analyzeProject(dir);
    expect(text).toContain(`**Findings:** ${run.findings.length}`);
    expect(text).toContain(`**Opportunities:** ${run.opportunities.length}`);
    expect(text).toContain(run.opportunities[0]!.title);
  }, 60_000);

  it('list_opportunities_here and get_opportunity_here read that run', async () => {
    const list = await callTool('list_opportunities_here', { limit: 3 });
    expect(list.text).toMatch(/^# Opportunities \(3 of \d+ total\)/);
    const id = /\*\*ID:\*\* (\S+)/.exec(list.text)![1]!;
    const detail = await callTool('get_opportunity_here', { id });
    expect(detail.isError).toBe(false);
    expect(detail.text).toContain(`**ID:** ${id}`);
    expect(detail.text).toContain('## What is wrong, and where');

    // Every finding is a case, with the code of its places; the list of opportunities states them
    const run = await analyzeProject(dir);
    const several = run.opportunities.find((o) => o.problem.includes('\n'))!;
    const bullets = several.problem.split('\n').map((s) => `- ${s}`).join('\n');
    const cases = (await callTool('get_opportunity_here', { id: several.id })).text;
    several.problem.split('\n').forEach((statement, i) => expect(cases).toContain(`\n${i + 1}. ${statement}\n`));
    const { file, start_line: line } = several.locations[0]!;
    expect(cases).toMatch(new RegExp(`\n\`${file.replace(/[.]/g, '\\.')}:${line}[^\n]*\`\n\n\`\`\`\n[^]*\n +${line} \\| `));
    expect((await callTool('list_opportunities_here', { limit: run.opportunities.length })).text).toContain(`**Problem:**\n\n${bullets}\n`);
    const one = run.opportunities.find((o) => !o.problem.includes('\n'))!;
    expect((await callTool('get_opportunity_here', { id: one.id })).text).toContain(`\n1. ${one.problem}\n`);
  });

  it('list_findings_here and list_entities_here read the run\'s findings and graph', async () => {
    expect((await callTool('list_findings_here', { severity: 'high' })).text).toMatch(/Findings|No findings/);
    // A health dimension lists the findings its score is computed from: together, the dimensions list every finding they score
    const counted = (text: string): number => Number(/\((\d+) of (\d+) total\)/.exec(text)?.[2] ?? 0);
    const all = counted((await callTool('list_findings_here', { limit: 1 })).text);
    let scored = 0;
    for (const dimension of HEALTH_DIMENSIONS) scored += counted((await callTool('list_findings_here', { dimension, limit: 1 })).text);
    expect(all).toBeGreaterThan(0);
    expect(scored).toBe(all);
    const files = await callTool('list_entities_here', { type: 'file' });
    expect(files.text).toMatch(/^# Entities: file\n/);
    expect(files.text).toContain('server.ts');
    expect((await callTool('list_entities_here', { query: 'server' })).text).toMatch(/^# Entities: “server”\n/);
  });

  it('list_findings_here takes the one filter every surface has: by rule, and where, with the places there', async () => {
    const total = (text: string): number => Number(/\(\S+ of (\S+) total\)/.exec(text)?.[1]?.replace(/,/g, '') ?? 0);
    const run = { findings: state.getAnalysisCache()!.findings };
    const one = run.findings.find((f) => f.locations.length > 0)!;
    const asked: Record<(typeof FINDINGS_FILTERS)[number], string> = {
      severity: one.severity, category: one.category, dimension: 'security', analyzer: one.analyzer_id, rule: String(one.metadata?.['rule_id']), path: one.locations[0]!.file,
    };
    // Each name the filter has is one the tool takes, and it lists what the engine's filter leaves
    for (const name of FINDINGS_FILTERS) {
      const answer = await callTool('list_findings_here', { [name]: asked[name], limit: 1 });
      expect(answer.isError, `${name}: ${answer.text.slice(0, 200)}`).toBe(false);
      expect(total(answer.text), name).toBe(findingsWhere(run.findings, { [name]: asked[name] }).length);
    }
    // Asked where: its rule is named, and the places are those there, with how many it has elsewhere
    const spread = run.findings.find((f) => new Set(f.locations.map((l) => l.file)).size > 1);
    const there = await callTool('list_findings_here', { path: one.locations[0]!.file, limit: 100 });
    expect(there.text).toContain(`- **Rule:** ${asked.rule}`);
    expect(there.text).toContain(`\`${one.locations[0]!.file}`);
    if (spread) {
      const file = spread.locations[0]!.file;
      const elsewhere = spread.locations.filter((l) => !l.file.toLowerCase().includes(file.toLowerCase())).length;
      expect((await callTool('list_findings_here', { path: file, rule: String(spread.metadata?.['rule_id']), limit: 100 })).text).toContain(`**Locations there** (it has ${plural(elsewhere, 'more place')} elsewhere):`);
    }
    expect((await callTool('list_findings_here', { path: 'no/such/place' })).text).toBe('No findings match the specified filters.');
  });

  it('a filter outside its vocabulary is refused, naming the values it takes, never ignored', async () => {
    const refused = async (name: string, args: Record<string, unknown>): Promise<string> => {
      const { text, isError } = await callTool(name, args);
      expect(isError, `${name} ${JSON.stringify(args)}`).toBe(true);
      return text;
    };
    expect(await refused('list_opportunities_here', { severity: 'urgent' })).toContain('severity: Invalid option: expected one of "critical"|"high"|"medium"|"low"|"info"');
    expect(await refused('list_opportunities_here', { status: 'open' })).toContain('"proposed"');
    expect(await refused('list_opportunities_here', { category: 'style' })).toContain('"security"');
    expect(await refused('list_findings_here', { severity: 'urgent' })).toContain('severity: ');
    expect(await refused('list_findings_here', { category: 'style' })).toContain('category: ');
    expect(await refused('list_findings_here', { dimension: 'speed' })).toContain('dimension: ');
    expect(await refused('list_entities_here', { query: 'server', type: 'widget' })).toContain('"function"');
    expect(await refused('list_entities_here', { query: 'server', limit: 1000 })).toContain('limit');
    // Within the vocabulary, the filter is applied
    const critical = await callTool('list_opportunities_here', { severity: 'critical' });
    expect(critical.isError).toBe(false);
    expect(critical.text).not.toMatch(/\*\*Severity:\*\* (high|medium|low|info)/);
    const files = await callTool('list_entities_here', { query: 'server', type: 'file', limit: 5 });
    expect(files.text).toMatch(/^# Entities: file, “server”\n/);
    expect(files.text).not.toMatch(/\((?:function|endpoint|dependency)\)/);
  });

  it('every parameter that takes one of a vocabulary carries it in its schema', async () => {
    // A vocabulary written into a description alone ("Filter by severity: critical, high, ...") is one a
    // client cannot check and the tool cannot refuse: the values belong in the schema's enum
    const listsValues = /:\s*[a-z_]+(?:,\s*[a-z_]+){2,}/;
    const { tools } = await client.listTools();
    const loose = tools.flatMap((tool) => Object.entries(tool.inputSchema.properties ?? {})
      .filter(([, schema]) => {
        const s = schema as { type?: string; enum?: unknown; description?: string };
        return s.type === 'string' && s.enum === undefined && listsValues.test(s.description ?? '');
      })
      .map(([name]) => `${tool.name}.${name}`));
    expect(loose).toEqual([]);
  });

  it('get_health_here and check_gate_here answer from the run, as the engine does', async () => {
    // The same index the server and dashboard show for these findings (one formula, in the engine)
    const cache = state.getAnalysisCache()!;
    const expected = scoreFindings(cache.findings, cache.coverage.productLines).overall;
    expect(cache.coverage.productLines).toBeGreaterThan(0);
    expect((await callTool('get_health_here')).text).toMatch(new RegExp(`^# Health index: ${expected}/100`));

    // The verdict `analyze --gate` exits with, for the same code
    const verdict = evaluateGate({ opportunities: state.getOpportunities().list(), coverage: cache.coverage, inForce: cache.gate });
    const gate = JSON.parse((await callTool('check_gate_here')).text) as GateVerdict & { summary: string; rules_summary: string };
    expect(gate).toEqual({ summary: describeGateVerdict(verdict), rules_summary: describeGateRules(cache.gate), ...verdict });
    expect(gate.verdict).toBe('fail');
    expect(gate.summary).toBe(`The gate fails: ${gate.failing.length} open opportunities fail the gate (at or above "critical").`);
    expect(gate.rules_summary).toBe('Fails on what the code added to an open opportunity at "high" or above, and on any open opportunity at "critical" or above; warns at "medium" or above (the default rules).');
    expect(gate.failing.length).toBeGreaterThan(0);
    expect(gate.warnings.length).toBeGreaterThan(0);
  });

  it('what_next_here names the first thing to do, and puts every open opportunity in one section', async () => {
    const cache = state.getAnalysisCache()!;
    const inbox = JSON.parse((await callTool('what_next_here')).text) as ProjectInbox;
    expect(inbox).toEqual(projectInbox({ opportunities: cache.opportunities, coverage: cache.coverage, inForce: cache.gate, since: cache.startedAt, kept: cache.code }));
    expect(inbox.sections[0]!.key).toBe('fails_gate');
    expect(inbox.next).toEqual(inbox.sections[0]!.items[0]);
    expect(inbox.next).toMatchObject({ action: 'decide', ranking: { rank: 1 } });
    expect(inbox.sections.flatMap((s) => s.items)).toHaveLength(cache.opportunities.length);
  });

  it('check_gate_here reads the project\'s own rules from its configuration', async () => {
    const own = await mkdtemp(join(tmpdir(), 'mcp-gate-'));
    try {
      await cp(FIXTURE, own, { recursive: true });
      await mkdir(join(own, PRODUCT.folder));
      await writeFile(join(own, PRODUCT.folder, 'config.json'), JSON.stringify({ version: '1', project: { name: 'sample' }, gate: { fail_on: 'none', warn_on: 'critical' } }));
      expect((await callTool('analyze_here', { path: own })).isError).toBe(false);
      const gate = JSON.parse((await callTool('check_gate_here')).text) as GateVerdict & { summary: string; rules_summary: string };
      expect(gate.in_force).toEqual({ rules: { fail_on: 'none', fail_on_added: 'none', warn_on: 'critical', categories: {}, rules: {} }, source: 'repository', file: `${PRODUCT.folder}/config.json` });
      expect(gate).toMatchObject({ verdict: 'pass', failing: [] });
      expect(gate.warnings.every((h) => h.severity === 'critical')).toBe(true);
      expect(gate.summary).toBe(`The gate passes, with ${gate.warnings.length} warnings.`);
    } finally {
      // The other tests read the first project's run
      expect((await callTool('analyze_here', { path: dir })).isError).toBe(false);
      await rm(own, { recursive: true, force: true });
    }
  });

  it('trace_entity_here lists who imports a file, and answers for a function\'s file, saying so', async () => {
    const graph = state.getGraph();
    const rows = (await graph.query(`SELECT id, name, type, qualified_name FROM entities`, [])) as Array<{ id: string; name: string; type: string; qualified_name: string }>;
    const db = rows.find((r) => r.type === 'file' && r.qualified_name.endsWith('src/db.ts'))!;
    expect(db).toBeDefined();
    const impact = await callTool('trace_entity_here', { entity: db.id });
    expect(impact.isError, impact.text).toBe(false);
    expect(impact.text).toMatch(/Direct dependents:\*\* [1-9]/);
    expect(impact.text).toContain('server.ts');
    expect(impact.text).not.toMatch(/risk level|blast radius|dead code/i);

    const fn = (await graph.query(
      `SELECT e.id, e.name FROM relationships r JOIN entities e ON e.id = r.target_id WHERE r.source_id = ? AND r.type = 'contains' AND e.type IN ('function', 'class')`,
      [db.id],
    ))[0] as { id: string; name: string } | undefined;
    if (fn) {
      const forFn = await callTool('trace_entity_here', { entity: fn.id });
      expect(forFn.text).toContain('calls between functions are not in the graph');
      expect(forFn.text).toContain('server.ts');
    }
  });

  it('explain_entity_here without a model gives the entity and its graph context, saying no model wrote it', async () => {
    const graph = state.getGraph();
    const rows = (await graph.query(`SELECT id, qualified_name, type FROM entities`, [])) as Array<{ id: string; type: string; qualified_name: string }>;
    const db = rows.find((r) => r.type === 'file' && r.qualified_name.endsWith('src/db.ts'))!;
    const key = process.env[PRODUCT.setting('LLM_API_KEY')];
    delete process.env[PRODUCT.setting('LLM_API_KEY')];
    try {
      const explained = await callTool('explain_entity_here', { entity: db.id });
      expect(explained.isError, explained.text).toBe(false);
      expect(explained.text).toMatch(/^# Entity Explanation: /);
      expect(explained.text).toContain('LLM explanation unavailable');
      expect(explained.text).toContain('## Graph Context');
      // each kind of connection in words, with how many there are and the entities at the other end
      expect(explained.text).toContain('- Imported by (1): src/server.ts (file)');
      const missing = await callTool('explain_entity_here', { entity: 'no-such-entity' });
      expect(missing).toEqual({ text: 'Entity not found: no-such-entity. Name it by its path, its qualified name or its id; `list_entities_here` finds them.', isError: true });
    } finally {
      if (key !== undefined) process.env[PRODUCT.setting('LLM_API_KEY')] = key;
    }
  });

  /** The entity of a kind whose qualified name is the one given. */
  const named = async (type: string, qualified: string): Promise<string> =>
    ((await state.getGraph().query('SELECT id FROM entities WHERE type = ? AND qualified_name = ?', [type, qualified]))[0] as { id: string }).id;

  it('what is said of an entity\'s connections is its own, on every entity of the project', async () => {
    const graph = state.getGraph();
    const rows = (await graph.query(`
      SELECT e.id, e.qualified_name AS name, COUNT(r.id) AS own FROM entities e
      LEFT JOIN relationships r ON r.source_id = e.id OR r.target_id = e.id GROUP BY e.id ORDER BY own DESC`, [])) as Array<{ id: string; name: string; own: number }>;
    expect(rows.length).toBeGreaterThan(20);
    for (const row of rows) {
      const { text } = await callTool('get_entity_here', { entity: row.id, limit: 200 });
      const listed = text.slice(text.indexOf('## Connections')).split('\n').filter((line) => line.startsWith('- **'));
      // As many as it has, each naming an entity it is related to (between two others is not a connection of this one)
      expect(listed, row.name).toHaveLength(row.own);
      for (const line of listed) {
        const other = /`([0-9a-f-]{36})`$/.exec(line)![1]!;
        const related = await graph.query('SELECT 1 FROM relationships WHERE (source_id = ? AND target_id = ?) OR (source_id = ? AND target_id = ?)', [row.id, other, other, row.id]);
        expect(related.length, `${row.name}: ${line}`).toBeGreaterThan(0);
      }
    }
  });

  it('explain_entity_here gives the model the entity\'s own connections, and says what is known when no answer holds', async () => {
    let answer = '';
    const asked: string[] = [];
    const llm = createHttpServer((req, res) => {
      let body = '';
      req.on('data', (chunk) => (body += String(chunk)));
      req.on('end', () => {
        asked.push(body);
        res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({
          id: 'c1', object: 'chat.completion', created: 0, model: 'local-model',
          choices: [{ index: 0, finish_reason: 'stop', message: { role: 'assistant', content: answer } }], usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 },
        }));
      });
    });
    await new Promise<void>((r) => llm.listen(0, '127.0.0.1', r));
    const set = { [PRODUCT.setting('LLM_API_KEY')]: 'k', [PRODUCT.setting('LLM_PROVIDER')]: 'openai', [PRODUCT.setting('LLM_MODEL')]: 'local-model', [PRODUCT.setting('LLM_BASE_URL')]: `http://127.0.0.1:${(llm.address() as AddressInfo).port}/v1` };
    const before = Object.fromEntries(Object.keys(set).map((k) => [k, process.env[k]]));
    Object.assign(process.env, set);
    try {
      answer = JSON.stringify({ summary: 'It opens the database and is used by the server.', responsibilities: ['Opens the database'], risks: [] });
      const explained = await callTool('explain_entity_here', { entity: 'src/db.ts' });
      expect(explained.text).toContain('It opens the database and is used by the server.');
      expect(explained.text).toContain('_Written by local-model from the knowledge-graph context above');
      expect(asked).toHaveLength(1);
      expect(asked[0]).toContain('Imported by (1): src/server.ts (file)');

      answer = 'I would rather not.';
      const without = await callTool('explain_entity_here', { entity: 'src/db.ts' });
      expect(asked).toHaveLength(3);
      expect(without.isError).toBe(false);
      expect(without.text).toContain('LLM explanation unavailable — the model gave none that holds (it contained no JSON object). Providing structured context instead.');
      expect(without.text).toContain('- Imported by (1): src/server.ts (file)');
    } finally {
      for (const [k, v] of Object.entries(before)) {
        if (v === undefined) delete process.env[k];
        else process.env[k] = v;
      }
      await new Promise((r) => llm.close(r));
    }
  });

  it('map_system_here says the parts of the project and of a folder, and says so of one that has none', async () => {
    const { text } = await callTool('map_system_here', {});
    expect(text).toMatch(/^# The parts of the project, what imports first\n/);
    expect(text).toMatch(/- \*\*src\*\* \(\d+ files, TypeScript\)/);
    expect((await callTool('map_system_here', { within: 'src/' })).text).toContain('# The parts of src/, what imports first');
    expect((await callTool('map_system_here', { within: 'nowhere' })).text).toBe('The latest analysis found no source file in "nowhere". Name a folder by its path from the root of the project.');
  });

  it('get_entity_here reads one kind a page at a time, and says how to read the rest', async () => {
    const repo = ((await state.getGraph().query(`SELECT id FROM entities WHERE type = 'repository'`))[0] as { id: string }).id;
    const total = Number(/### Contains \((\d+)/.exec((await callTool('get_entity_here', { entity: repo })).text)![1]);
    const first = await callTool('get_entity_here', { entity: repo, direction: 'out', relationship: 'contains', limit: 3 });
    expect(first.text).toContain(`### Contains (${total}, 1 to 3 shown)`);
    expect(first.text).toContain('_The rest: `get_entity_here` with `direction` "out", `relationship` "contains" and `offset` 3._');
    const last = await callTool('get_entity_here', { entity: repo, direction: 'out', relationship: 'contains', limit: 3, offset: total - 1 });
    expect(last.text).toContain(`### Contains (${total}, ${total} to ${total} shown)`);
    expect(last.text).not.toContain('_The rest:');
    expect((await callTool('get_entity_here', { entity: repo, direction: 'in' })).text).toContain('No connections of this kind are in the graph.');
    expect(await callTool('get_entity_here', { entity: repo, relationship: 'likes' })).toMatchObject({ isError: true });
  });

  it('list_entities_here says how many of a type there are, and what each is connected to', async () => {
    const { text } = await callTool('list_entities_here', { type: 'file', limit: 2 });
    expect(text).toMatch(/\*\*Results:\*\* 2 entities of \d+, what the most depends on first\n/);
    // the first of them is the file the most files import, as the graph's own listing has it
    const [first] = (await state.getGraph().listEntities({ type: 'file', limit: 1 })).data;
    expect(first!.dependents).toBeGreaterThan(0);
    expect(text.indexOf(`## ${first!.name}\n`)).toBe(text.indexOf('## '));
    expect((await callTool('list_entities_here', { query: 'src/server.ts', limit: 1 })).text).toMatch(/- \*\*Connections:\*\* Contains \d+ · Contained in 1 · Imports 3\n/);
  });

  it('trace_entity_here says whether one entity depends on another, and by which chain', async () => {
    const [server, db, a, b] = [await named('file', 'src/server.ts'), await named('file', 'src/db.ts'), await named('file', 'src/cycle-a.ts'), await named('file', 'src/cycle-b.ts')];
    const direct = await callTool('trace_entity_here', { entity: server, direction: 'out', to: db });
    expect(direct.text).toContain('## Does it depend on src/db.ts?\n\nYes, directly. The shortest chain:\n\n1. **src/server.ts** (file)');
    expect(direct.text).toContain('\n2. **src/db.ts** (file)');
    expect(direct.text).toMatch(/\*\*Direct dependencies:\*\* 3\n/);
    expect((await callTool('trace_entity_here', { entity: db, direction: 'out', to: server })).text).toContain('No: no chain of imports, package dependencies or model use leads to it.');
    // Two files that import each other: each depends on the other, and neither on itself twice
    const cycle = await callTool('trace_entity_here', { entity: a, direction: 'out', to: b });
    expect(cycle.text).toContain('Yes, directly.');
    expect(cycle.text).toContain('- **All dependencies (transitively):** 1');
    expect((await callTool('trace_entity_here', { entity: a, direction: 'out', to: a })).text).toContain('It is the same entity.');
    expect(await callTool('trace_entity_here', { entity: a, direction: 'out', to: 'no-such-entity' })).toMatchObject({ text: expect.stringMatching(/^Entity not found: no-such-entity\./), isError: true });
    // A function is answered for its file, and the answer says so
    const fn = ((await state.getGraph().query(`SELECT id FROM entities WHERE type = 'function' AND qualified_name LIKE 'src/cycle-a.ts#%'`))[0] as { id: string }).id;
    expect((await callTool('trace_entity_here', { entity: fn, direction: 'out' })).text).toMatch(/is a function; calls between functions are not in the graph, so this answers for its file, src\/cycle-a\.ts\./);
  });

  it('every graph tool takes an entity by its path, its qualified name or its name, and asks which when it could be several', async () => {
    const byId = async (tool: string, id: string) => (await callTool(tool, { entity: id })).text;
    const db = await named('file', 'src/db.ts');
    for (const tool of ['get_entity_here', 'explain_entity_here', 'trace_entity_here']) {
      const text = await byId(tool, db);
      expect(text, tool).toContain('src/db.ts');
      for (const word of ['src/db.ts', 'db.ts', db.slice(0, 8)]) expect((await callTool(tool, { entity: word })).text, `${tool} ${word}`).toBe(text);
    }
    expect((await callTool('trace_entity_here', { entity: 'src/server.ts', direction: 'out', to: 'src/db.ts' })).text).toContain('Yes, directly.');
    expect((await callTool('get_entity_here', { entity: 'src/server.ts#run' })).text).toContain('- **Type:** function');

    // A name several entities have: they are named, and none is picked
    const twice = ((await state.getGraph().query('SELECT name, COUNT(*) AS n FROM entities WHERE name NOT IN (SELECT qualified_name FROM entities) GROUP BY name HAVING n > 1 ORDER BY n DESC, name LIMIT 1', []))[0] as { name: string; n: number });
    const which = await callTool('get_entity_here', { entity: twice.name });
    expect(which.isError).toBe(true);
    expect(which.text).toContain(`"${twice.name}" could be any of ${twice.n} entities. Ask again with the qualified name or the id of one:`);
    expect(which.text.match(/^- \*\*/gm)).toHaveLength(twice.n);
  });

  it('trace_entity_here answers, either way, however many ways lead from one file to another', async () => {
    // Eighteen layers of six files, each importing every file of the next: 6^17 ways from the first to the last
    const at = '2026-12-23T00:00:00.000Z';
    const uuid = (n: number) => `00000000-0000-4000-9000-${String(n).padStart(12, '0')}`;
    const files = Array.from({ length: 18 * 6 }, (_, n) => ({
      id: uuid(n), type: 'file' as const, name: `${n}.ts`, qualified_name: `dense/${n}.ts`, source: 'dense', properties: {}, tags: [], created_at: at, updated_at: at,
    }));
    const imports = files.slice(0, -6).flatMap((from, n) => Array.from({ length: 6 }, (_, i) => ({
      id: uuid(1000 + n * 6 + i), type: 'imports' as const, source_id: from.id, target_id: uuid((Math.floor(n / 6) + 1) * 6 + i), properties: {}, confidence: 1, source: 'dense', created_at: at, updated_at: at,
    })));
    const graph = state.getGraph();
    await graph.syncSnapshot('dense', files, imports);
    try {
      expect((await callTool('trace_entity_here', { entity: uuid(107) })).text).toContain('- **All dependents (transitively):** 102\n');
      const chain = await callTool('trace_entity_here', { entity: uuid(0), direction: 'out', to: uuid(107) });
      expect(chain.text).toContain('Yes, by 17 steps. The shortest chain:');
      expect(chain.text).toMatch(/\n18\. \*\*dense\/107\.ts\*\*/);
    } finally {
      await graph.syncSnapshot('dense', [], []);
    }
  }, 20_000);

  it('the local resources render the run, as parts of the one report', async () => {
    const read = async (uri: string) => ((await client.readResource({ uri })).contents[0] as { text: string }).text;
    const input = state.reportInput()!;
    // Each resource is the report every surface renders, or a part of it
    expect(await read(`${PRODUCT.scheme}report/latest`)).toBe(generateReport(input, 'markdown'));
    expect(await read(`${PRODUCT.scheme}health/latest`)).toBe(generateReport(input, 'markdown', { sections: ['health', 'findings'] }));
    expect(await read(`${PRODUCT.scheme}opportunities/top`)).toBe(generateReport(input, 'markdown', { sections: ['opportunities'], limit: 10 }));
    expect(await read(`${PRODUCT.scheme}health/latest`)).toContain(`**Health index ${scoreFindings(state.getAnalysisCache()!.findings, state.getAnalysisCache()!.coverage.productLines).overall}/100`);
    expect(await read(`${PRODUCT.scheme}graph/summary`)).toMatch(/\*\*Total Entities:\*\* [1-9]/);
    expect(await read(`${PRODUCT.scheme}gate/verdict`)).toBe(generateReport(input, 'markdown', { sections: ['gate'] }));
    expect(await read(`${PRODUCT.scheme}gate/verdict`)).toContain('## Gate\n\n**The gate fails: ');
  });

  it('analyze_here reads production metrics with the token from the environment and quantifies what they bound', async () => {
    const metrics = createHttpServer((req, res) => {
      if (req.headers.authorization !== 'Bearer mcp-metrics-token') return void res.writeHead(401).end();
      res.writeHead(200, { 'content-type': 'text/plain' }).end('svc_llm_cost_usd_24h 2.5\nsvc_alert{label="mail_failing"} 1\n');
    });
    await new Promise<void>((r) => metrics.listen(0, '127.0.0.1', r));
    const url = `http://127.0.0.1:${(metrics.address() as AddressInfo).port}/metrics`;
    try {
      process.env[PRODUCT.setting('METRICS_TOKEN')] = 'mcp-metrics-token';
      const { text, isError } = await callTool('analyze_here', { path: dir, metrics_url: url });
      expect(isError, text).toBe(false);
      expect(text).toContain('## Production');
      expect(text).toContain('- **Alerts firing:** mail_failing');
      expect(text).toContain('$2.50 (measured by the service: svc_llm_cost_usd_24h)');
      expect(text).not.toContain('mcp-metrics-token');
      const uncapped = state.getAnalysisCache()!.opportunities.find((o) => o.tags.includes('ai.llm-call-without-output-cap'));
      expect(uncapped?.expected_impact.quantification).toMatchObject({ status: 'quantified', low: 0, high: 2.5, unit: 'USD' });

      delete process.env[PRODUCT.setting('METRICS_TOKEN')];
      const failed = await callTool('analyze_here', { path: dir, metrics_url: url });
      expect(failed.isError).toBe(false);
      expect(failed.text).toMatch(/Not read: The endpoint refused the request \(HTTP 401\): it needs a token\. The analysis ran without production evidence\./);
    } finally {
      delete process.env[PRODUCT.setting('METRICS_TOKEN')];
      metrics.closeAllConnections();
      await new Promise<void>((r) => metrics.close(() => r()));
    }
  }, 60_000);

  it('include_reasoning explains every open opportunity with the code at hand, reuses unchanged ones, and the detail shows them', async () => {
    // an explanation reads each location whose code it was shown; the brief starts with the first open opportunity
    const answer = (input: string) => JSON.stringify({
      summary: 'The flagged code does what the rule describes, which matters for this project.',
      findings: [...input.matchAll(/^Code at (\S+):$/gm)].map((m) => ({ location: m[1], verdict: 'confirmed', reason: 'The shown line does what the rule says.' })),
      priority: 'Its weight comes from its severity and confidence; nothing here changes its urgency.',
      effort: 'One change per location; the estimate fits the code shown.',
      steps: ['Change it as the rule recommends.'], caveats: [],
    });
    const brief = (input: string) => JSON.stringify({
      summary: 'One local analysis; its open opportunities are listed in rank order with their readings.',
      start_with: [{ opportunity: /^#1 \[([0-9a-f-]+)\]/m.exec(input)?.[1] ?? 'none', why: 'Ranked first and confirmed where its code was read.' }],
      likely_noise: [],
      health: 'The findings of the first opportunity carry the most health weight here.',
    });
    // the challenger of the debate lets every verdict stand
    const challenge = (input: string) => JSON.stringify({
      readings: [...input.matchAll(/^Location (\S+): current verdict (\w+)\./gm)].map((m) => ({ location: m[1], stands: true, verdict: m[2], reason: 'The evidence shown does not change it.', cites: [], look_for: [] })),
    });
    const seen: string[] = [];
    const briefs: string[] = [];
    const debates: string[] = [];
    const api = createHttpServer((req, res) => {
      let raw = '';
      req.on('data', (c: Buffer) => (raw += c.toString()));
      req.on('end', () => {
        const body = JSON.parse(raw) as { system?: string; messages: Array<{ content: string }> };
        const input = body.messages[0]!.content;
        const isBrief = String(body.system ?? '').startsWith('You brief');
        const isChallenge = String(body.system ?? '').startsWith('You check readings');
        (isBrief ? briefs : isChallenge ? debates : seen).push(input);
        res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({
          id: 'msg', type: 'message', role: 'assistant', model: 'claude-opus-5-5', content: [{ type: 'text', text: isBrief ? brief(input) : isChallenge ? challenge(input) : answer(input) }],
          stop_reason: 'end_turn', stop_sequence: null, usage: { input_tokens: 10, output_tokens: 10 },
        }));
      });
    });
    await new Promise<void>((r) => api.listen(0, '127.0.0.1', r));
    const env = { [PRODUCT.setting('LLM_API_KEY')]: 'test-key', [PRODUCT.setting('LLM_PROVIDER')]: 'anthropic', [PRODUCT.setting('LLM_BASE_URL')]: `http://127.0.0.1:${(api.address() as AddressInfo).port}` };
    Object.assign(process.env, env);
    try {
      const first = await callTool('analyze_here', { path: dir, include_reasoning: true });
      expect(first.isError, first.text).toBe(false);
      const n = state.getAnalysisCache()!.opportunities.length;
      expect(first.text).toContain(`## Explanations\n\n${n} written by claude-opus-5-5, 0 reused (unchanged since they were written), 0 failed, of ${n} open opportunities.`);
      // n explanations, a challenge for each opportunity whose verdicts were debated, and the brief
      expect(first.text).toContain(`The model read ${(n + debates.length + 1) * 10} tokens and wrote ${(n + debates.length + 1) * 10}.`);
      expect(seen).toHaveLength(n);
      const debated = state.getAnalysisCache()!.opportunities.flatMap((o) => (o.explanation?.findings ?? []).filter((f) => f.debate));
      expect(state.getAnalysisCache()!.explanations!.debate).toMatchObject({ debated: debated.length, upheld: debated.length, changed: 0, disputed: 0, unresolved: 0 });
      if (debated.length > 0) expect(first.text).toContain(`Debate: ${plural(debated.length, 'verdict')} checked against more of the code: ${debated.length} upheld, 0 changed, 0 disputed, 0 unresolved (${debated.length} in this analysis).`);
      expect(seen.some((c) => c.includes('Code at '))).toBe(true);
      const top = state.getAnalysisCache()!.opportunities[0]!;
      expect(first.text).toContain('## Brief');
      expect(first.text).toContain(`1. ${top.title} (\`${top.id}\`): Ranked first and confirmed where its code was read.`);
      expect(briefs[0]).toMatch(/^Health index \(rule engine\): \d+ of 100/m);

      const detail = await callTool('get_opportunity_here', { id: top.id });
      expect(detail.text).toContain('## How it was found');
      expect(detail.text).toMatch(/## Priority\n\nRank 1 of \d+ open: severity [\d.]+ \(\d+ locations?\) × confidence \d+% ÷ [\d.]+ hours? of effort = [\d.]+\./);
      expect(detail.text).toContain('## Explanation');
      expect(detail.text).toContain('Written by a language model (claude-opus-5-5)');
      expect(detail.text).toContain('**Priority here:** Its weight comes from its severity and confidence');
      expect(detail.text).toContain('**Effort here:** One change per location');
      expect(detail.text).toContain('1. Change it as the rule recommends.');
      expect(detail.text).not.toMatch(/Consensus|Supporters|Provenance/);

      const again = await callTool('analyze_here', { path: dir, include_reasoning: true });
      expect(again.text).toContain(`0 written, ${n} reused`);
      expect(seen).toHaveLength(n); // nothing asked again
      expect(state.getAnalysisCache()!.explanations?.brief).toEqual({ status: 'reused' });
      expect(briefs).toHaveLength(1);
    } finally {
      for (const k of Object.keys(env)) delete process.env[k];
      api.closeAllConnections();
      await new Promise<void>((r) => api.close(() => r()));
    }
  }, 60_000);
});

describe('what an analysis checked', () => {
  it('get_health_here scores only the dimensions whose rules ran and says what was left out', async () => {
    const { text, isError } = await callTool('analyze_here', { path: dir, analyzers: ['security'] });
    expect(isError, text).toBe(false);
    const health = (await callTool('get_health_here')).text;
    expect(health).toMatch(/^# Health index: \d+\/100 \(from the rules that ran\)/);
    expect(health).toMatch(/\*\*Rules:\*\* \d+ of \d+ rules ran; left out: /);
    expect(health).toContain('not measured');
    // Security was measured: its row has a number
    expect(health).toMatch(/\| security \| \d+\/100 \| /);
  }, 60_000);

  it('check_change_here says what an edit does against its base, for an agent between two edits', async () => {
    const repo = await mkdtemp(join(tmpdir(), 'mcp-change-'));
    try {
      await cp(FIXTURE, repo, { recursive: true });
      const env = { ...process.env, GIT_AUTHOR_NAME: 'Fixture', GIT_AUTHOR_EMAIL: 'fixture@example.invalid', GIT_COMMITTER_NAME: 'Fixture', GIT_COMMITTER_EMAIL: 'fixture@example.invalid' };
      const git = (...args: string[]): void => void execFileSync('git', ['-c', 'commit.gpgsign=false', ...args], { cwd: repo, env });
      git('init', '--quiet', '--initial-branch=main');
      git('add', '--all');
      git('commit', '--quiet', '-m', 'base');
      // The edit: the shell command built from input goes with the file that held it
      await rm(join(repo, 'app.py'));
      const { text, isError } = await callTool('check_change_here', { path: repo });
      expect(isError, text).toBe(false);
      const report = JSON.parse(text) as { verdict: string; summary: string; introduced: unknown[]; fixed: Array<{ rule: string; before: number; after: number }> };
      expect(report.verdict).toBe('pass');
      expect(report.introduced).toEqual([]);
      expect(report.fixed).toEqual(expect.arrayContaining([expect.objectContaining({ rule: 'security.shell-command-from-input', before: 1, after: 0 })]));
      expect(report.summary).toMatch(/^This change introduces no finding and fixes \d+ findings\. It passes\.$/);
      // A base the repository does not have is said, not judged as passing
      const missing = await callTool('check_change_here', { path: repo, base: 'no-such-branch' });
      expect(missing).toEqual({ isError: true, text: 'The change could not be judged: No commit "no-such-branch" in this repository.' });
    } finally {
      await rm(repo, { recursive: true, force: true });
    }
  }, 120_000);
});


describe('a project whose code is not read', () => {
  it('analyze_here says once why the rules that read code did not run, however many they are', async () => {
    const rust = await mkdtemp(join(tmpdir(), 'mcp-rust-'));
    try {
      await mkdir(join(rust, 'src'));
      await writeFile(join(rust, 'src', 'main.rs'), 'fn main() {}\n');
      await writeFile(join(rust, 'Cargo.toml'), '[package]\nname = "svc"\nversion = "0.1.0"\n');
      const { text, isError } = await callTool('analyze_here', { path: rust });
      expect(isError, text).toBe(false);
      const reason = `none of the 1 source file was read (Rust 1; ${PRODUCT.name} reads TypeScript, JavaScript, Python and Go, and the script of Vue, Svelte and Astro components)`;
      const said = text.split('\n').filter((line) => line.startsWith('- ') && line.includes(reason));
      expect(said).toHaveLength(1);
      expect(said[0]).toMatch(/^- [\w.-]+, [\w.-]+, [\w.-]+, [\w.-]+ and \d+ more: none of the 1 source file was read/);
      const gate = JSON.parse((await callTool('check_gate_here')).text) as GateVerdict;
      expect(gate.verdict).toBe('fail');
      expect(gate.reasons.join(' ')).toContain("None of the project's 1 source file was read");
    } finally {
      await rm(rust, { recursive: true, force: true });
    }
  }, 60_000);
});
