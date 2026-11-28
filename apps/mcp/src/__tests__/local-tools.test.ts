/**
 * The local tools and resources on a real analysis (no mocks): a real MCP
 * client drives the server over an in-memory transport, `analyze_project`
 * runs the shared engine on a copy of the engine's sample app, and the other
 * local tools read that run. No Recurrsive server is involved.
 */

import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { cp, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { createServer as createHttpServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { VERSION } from '@recurrsive/core';
import { analyzeProject, scoreFindings } from '@recurrsive/engine';
import { createServer } from '../server.js';
import { state } from '../state.js';

const FIXTURE = resolve(__dirname, '../../../../packages/engine/src/__tests__/fixtures/sample-app');

let client: Client;
let dir: string;

async function callTool(name: string, args: Record<string, unknown> = {}): Promise<{ text: string; isError: boolean }> {
  const result = await client.callTool({ name, arguments: args });
  return { text: (result.content as Array<{ text: string }>)[0]!.text, isError: result.isError === true };
}

beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), 'recurrsive-mcp-local-'));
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
  it('analyze_project runs the shared engine: the same findings and opportunities as analyzeProject()', async () => {
    const { text, isError } = await callTool('analyze_project', { path: dir });
    expect(isError, text).toBe(false);
    const run = await analyzeProject(dir);
    expect(text).toContain(`**Findings:** ${run.findings.length}`);
    expect(text).toContain(`**Opportunities:** ${run.opportunities.length}`);
    expect(text).toContain(run.opportunities[0]!.title);
  }, 60_000);

  it('get_opportunities and get_opportunity_detail read that run', async () => {
    const list = await callTool('get_opportunities', { top_n: 3 });
    expect(list.text).toMatch(/^# Opportunities \(3 of \d+ total\)/);
    const id = /\*\*ID:\*\* (\S+)/.exec(list.text)![1]!;
    const detail = await callTool('get_opportunity_detail', { id });
    expect(detail.isError).toBe(false);
    expect(detail.text).toContain(`**ID:** ${id}`);
    expect(detail.text).toContain('## Evidence');
  });

  it('list_findings, query_graph and search_graph read the run\'s findings and graph', async () => {
    expect((await callTool('list_findings', { severity: 'high' })).text).toMatch(/Findings|No findings/);
    const graph = await callTool('query_graph', { query: 'file' });
    expect(graph.text).toMatch(/^# Graph Query Results/);
    expect(graph.text).toContain('server.ts');
    const search = await callTool('search_graph', { query: 'server' });
    expect(search.isError).toBe(false);
  });

  it('get_health_score and evaluate_policies answer from the run', async () => {
    // The same index the server and dashboard show for these findings (one formula, in the engine)
    const expected = scoreFindings(state.getAnalysisCache()!.findings).overall;
    expect((await callTool('get_health_score')).text).toMatch(new RegExp(`^# Health index: ${expected}/100`));
    const policies = JSON.parse((await callTool('evaluate_policies')).text);
    expect(policies.summary.total).toBeGreaterThan(0);
  });

  it('export_snapshot and import_snapshot round-trip the graph; an invalid record imports nothing', async () => {
    const snapshot = JSON.parse((await callTool('export_snapshot')).text);
    expect(snapshot.version).toBe(VERSION);
    expect(snapshot.stats.entity_count).toBe(snapshot.entities.length);
    expect(snapshot.entities.length).toBeGreaterThan(0);

    const file = join(dir, 'snapshot.json');
    await writeFile(file, JSON.stringify(snapshot));
    const imported = JSON.parse((await callTool('import_snapshot', { snapshot_path: file })).text);
    expect(imported).toMatchObject({ entities_imported: snapshot.entities.length, relationships_imported: snapshot.relationships.length });

    const bad = join(dir, 'bad-snapshot.json');
    await writeFile(bad, JSON.stringify({ ...snapshot, entities: [{ id: 'x' }] }));
    const refused = await callTool('import_snapshot', { snapshot_path: bad });
    expect(refused.isError).toBe(true);
    expect(refused.text).toContain('entities[0] does not match the entity schema. Nothing was imported.');
  });

  it('the local resources render the run', async () => {
    const read = async (uri: string) => ((await client.readResource({ uri })).contents[0] as { text: string }).text;
    expect(await read('recurrsive://health/latest')).toMatch(new RegExp(`\\*\\*Health index:\\*\\* ${scoreFindings(state.getAnalysisCache()!.findings).overall}/100`));
    expect(await read('recurrsive://opportunities/top')).toMatch(/^# Top \d+ Opportunities/);
    expect(await read('recurrsive://graph/summary')).toMatch(/\*\*Total Entities:\*\* [1-9]/);
    expect(await read('recurrsive://policies/active')).toContain('## Compliance Summary');
  });

  it('analyze_project reads production metrics with the token from the environment and quantifies what they bound', async () => {
    const metrics = createHttpServer((req, res) => {
      if (req.headers.authorization !== 'Bearer mcp-metrics-token') return void res.writeHead(401).end();
      res.writeHead(200, { 'content-type': 'text/plain' }).end('svc_llm_cost_usd_24h 2.5\nsvc_alert{label="mail_failing"} 1\n');
    });
    await new Promise<void>((r) => metrics.listen(0, '127.0.0.1', r));
    const url = `http://127.0.0.1:${(metrics.address() as AddressInfo).port}/metrics`;
    try {
      process.env['RECURRSIVE_METRICS_TOKEN'] = 'mcp-metrics-token';
      const { text, isError } = await callTool('analyze_project', { path: dir, metrics_url: url });
      expect(isError, text).toBe(false);
      expect(text).toContain('## Production');
      expect(text).toContain('- **Alerts firing:** mail_failing');
      expect(text).toContain('$2.50 (measured by the service: svc_llm_cost_usd_24h)');
      expect(text).not.toContain('mcp-metrics-token');
      const uncapped = state.getAnalysisCache()!.opportunities.find((o) => o.tags.includes('ai.llm-call-without-output-cap'));
      expect(uncapped?.expected_impact.quantification).toMatchObject({ status: 'quantified', low: 0, high: 2.5, unit: 'USD' });

      delete process.env['RECURRSIVE_METRICS_TOKEN'];
      const failed = await callTool('analyze_project', { path: dir, metrics_url: url });
      expect(failed.isError).toBe(false);
      expect(failed.text).toMatch(/Not read: The endpoint refused the request \(HTTP 401\): it needs a token\. The analysis ran without production evidence\./);
    } finally {
      delete process.env['RECURRSIVE_METRICS_TOKEN'];
      metrics.closeAllConnections();
      await new Promise<void>((r) => metrics.close(() => r()));
    }
  }, 60_000);
});
