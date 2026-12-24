/**
 * A decision recorded in a directory is the directory's. The local MCP tools
 * compare an analysis with the one before: the record `recurrsive analyze`
 * keeps in the project's directory when there is one (so a rejection made
 * with the CLI is not open again for the agent, and `check_gate` answers as
 * `recurrsive gate` does), and this session's own previous analysis when
 * there is none (so an agent that fixes what it was shown, and analyzes
 * again, is told it is fixed). Real directories, the real server over MCP.
 */

import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import type { GateVerdict } from '@recurrsive/core';
import { analyzeProject, evaluateGate, type ProjectInbox } from '@recurrsive/engine';
import { OpportunityManager, ruleOf } from '@recurrsive/opportunities';
import { createServer } from '../server.js';
import { state } from '../state.js';

const FIXTURE = resolve(__dirname, '../../../../packages/engine/src/__tests__/fixtures/sample-app');
const RULE = 'security.insecure-random-token';

let client: Client;
let root: string;

async function callTool(name: string, args: Record<string, unknown> = {}): Promise<string> {
  const result = await client.callTool({ name, arguments: args });
  expect(result.isError, JSON.stringify(result.content)).not.toBe(true);
  return (result.content as Array<{ text: string }>)[0]!.text;
}
async function copy(name: string): Promise<string> {
  const dir = join(root, name);
  await cp(FIXTURE, dir, { recursive: true });
  return dir;
}
async function fix(dir: string): Promise<void> {
  const server = join(dir, 'src', 'server.ts');
  await writeFile(server, (await readFile(server, 'utf-8')).replace('Math.random().toString(36)', 'crypto.randomUUID()'));
}

beforeAll(async () => {
  root = await mkdtemp(join(tmpdir(), 'recurrsive-mcp-record-'));
  const server = createServer();
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  await server.connect(serverTransport);
  client = new Client({ name: 'directory-record-test', version: '1.0.0' });
  await client.connect(clientTransport);
});

afterAll(async () => {
  await client.close();
  await state.dispose();
  await rm(root, { recursive: true, force: true });
});

describe('with no record in the directory', () => {
  it('compares with this session\'s analysis before: fixing what it showed, and analyzing again, is a fix', async () => {
    const dir = await copy('session');
    const first = await callTool('analyze_project', { path: dir });
    expect(first).not.toContain('**Since');

    expect(await callTool('analyze_project', { path: dir })).toContain("**Since this session's analysis before:** no change");

    await fix(dir);
    const again = await callTool('analyze_project', { path: dir });
    expect(again).toContain("**Since this session's analysis before:** 1 validated (fixed, confirmed by this run)");
    const fixed = state.getAnalysisCache()!.opportunities.find((o) => ruleOf(o) === RULE)!;
    expect(fixed).toMatchObject({ status: 'validated', resolution: 'verified' });
    expect(fixed.decision_reason).toContain('before it was accepted: the rule no longer reports it, and src/server.ts changed since it did.');
    // What the agent is told to do now has it as the news of this analysis
    const inbox = JSON.parse(await callTool('what_next')) as ProjectInbox;
    expect(inbox.sections.find((s) => s.key === 'verified')!.items.map((i) => i.id)).toEqual([fixed.id]);
  });

  it('does not compare one project with another analyzed earlier in the session', async () => {
    const other = await copy('other');
    expect(await callTool('analyze_project', { path: other })).not.toContain('**Since');
  });
});

describe('with the record `recurrsive analyze` keeps in the directory', () => {
  it('a rejection made there is not open again, and check_gate answers as the record does', async () => {
    const dir = await copy('recorded');
    // The record as the CLI writes it: the opportunities with their decisions, and what made the analysis
    const run = await analyzeProject(dir);
    const kept = new OpportunityManager(run.opportunities);
    const rejected = run.opportunities.find((o) => evaluateGate({ opportunities: [o], coverage: run.coverage, inForce: run.gate }).failing.length > 0)!;
    kept.updateStatus(rejected.id, 'rejected', 'accepted for this project');
    await mkdir(join(dir, '.recurrsive'), { recursive: true });
    await kept.save(join(dir, '.recurrsive', 'opportunities.json'));
    await writeFile(join(dir, '.recurrsive', 'analysis.json'), JSON.stringify({ engine_version: run.engineVersion, suppressions: { applied: [] } }));

    const text = await callTool('analyze_project', { path: dir });
    expect(text).toContain("**Since the analysis recorded in the project's directory (`recurrsive analyze`):** no change");
    const mine = state.getAnalysisCache()!.opportunities.find((o) => o.id === rejected.id)!;
    expect(mine).toMatchObject({ status: 'rejected', decision_reason: 'accepted for this project' });

    const gate = JSON.parse(await callTool('check_gate')) as GateVerdict;
    const recorded = evaluateGate({ opportunities: kept.list(), coverage: run.coverage, inForce: run.gate });
    expect(gate.failing.map((hit) => hit.id)).not.toContain(rejected.id);
    expect(gate.failing.map((hit) => hit.id).sort()).toEqual(recorded.failing.map((hit) => hit.id).sort());
    expect(gate.warnings.map((hit) => hit.id).sort()).toEqual(recorded.warnings.map((hit) => hit.id).sort());
    expect(gate.verdict).toBe(recorded.verdict);
  });
});
