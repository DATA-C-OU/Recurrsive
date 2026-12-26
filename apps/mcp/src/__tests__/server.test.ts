/**
 * The MCP server as a client sees it (no mocks): the real SDK over an
 * in-memory transport. Checks the server's identity, the exact catalog of
 * tools, resources and prompts, that every tool describes itself and its
 * input, that the server-backed ones say they read a Recurrsive server, what
 * the local tools and resources answer before any analysis, and that every
 * tool a prompt tells the assistant to use exists. Then the built
 * binary (dist/bin.js, built before tests by turbo) over stdio, as an MCP
 * client starts it.
 */

import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { createServer as createNetServer, type AddressInfo } from 'node:net';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { Client } from '@modelcontextprotocol/client';
import { StdioClientTransport } from '@modelcontextprotocol/client/stdio';
import { InMemoryTransport } from '@modelcontextprotocol/client';
import { VERSION } from '@recurrsive/core';
import { buildReference } from '../../scripts/reference.mjs';
import { createServer } from '../server.js';
import { ROLE, WHERE } from '@recurrsive/tools/mcp';

/** Tools that run the engine in the MCP process. */
const LOCAL_TOOLS = [
  'analyze_project', 'get_opportunities', 'get_opportunity_detail', 'query_graph', 'get_health_score',
  'map_system', 'list_findings', 'get_entity', 'trace_dependency', 'explain_entity', 'analyze_impact', 'search_graph',
  'what_next', 'check_gate', 'check_change',
];

/** Tools that call the Recurrsive server's API (exercised in server-backed.test.ts). */
const SERVER_TOOLS = [
  'list_projects', 'get_project', 'compare_project_health', 'get_analysis_brief', 'get_inbox', 'get_gate',
  'list_server_opportunities', 'get_server_opportunity', 'write_fix', 'decide_opportunities', 'undo_decisions',
  'list_server_findings', 'get_server_health', 'list_server_rules', 'get_server_production',
  'map_server_project', 'get_server_entity', 'trace_server_entity',
  'get_timeline', 'compare_analysis_runs',
  'search_codebase', 'get_audit_events',
  'export_report',
  'start_analysis', 'get_analysis_status',
  'list_webhooks', 'register_webhook', 'manage_webhook',
];

const LOCAL_RESOURCES = [
  'recurrsive://health/latest', 'recurrsive://opportunities/top', 'recurrsive://graph/summary',
  'recurrsive://report/latest', 'recurrsive://gate/verdict',
];

const SERVER_RESOURCES = [
  'recurrsive://webhooks/status', 'recurrsive://platform/status', 'recurrsive://projects/list', 'recurrsive://projects/comparison',
];

/** What there is of every project, each listed by the project's name once a server answers. */
const PROJECT_PAGES = ['recurrsive://projects/{project}/summary', 'recurrsive://projects/{project}/timeline'];

const PROMPTS = ['brief', 'fix', 'review_change'];

/** The words of a text that are written as a tool's name is, but for the names of arguments and answers. */
const namedIn = (text: string): string[] => [...text.matchAll(/\b[a-z]+(?:_[a-z]+)+\b/g)].map(([name]) => name).filter((name) => name !== 'false_positive');

let client: Client;

beforeAll(async () => {
  const server = createServer(() => true); // every role's: what a key of its own opens
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  await server.connect(serverTransport);
  client = new Client({ name: 'catalog-test', version: '1.0.0' });
  await client.connect(clientTransport);
});

afterAll(async () => {
  await client.close();
});

describe('MCP server', () => {
  it('identifies itself as recurrsive with the product version', () => {
    expect(client.getServerVersion()).toMatchObject({ name: 'recurrsive', version: VERSION });
  });

  it('registers exactly the local and server-backed tools', async () => {
    const { tools } = await client.listTools();
    expect(tools.map((t) => t.name).sort()).toEqual([...LOCAL_TOOLS, ...SERVER_TOOLS].sort());
  });

  it('describes every tool and its input', async () => {
    const { tools } = await client.listTools();
    for (const tool of tools) {
      expect(tool.description?.length ?? 0, tool.name).toBeGreaterThan(40);
      expect(tool.inputSchema.type, tool.name).toBe('object');
    }
  });

  it('every tool takes the arguments it declares and no others: one it does not take is refused by name, never dropped', async () => {
    const { tools } = await client.listTools();
    expect(tools).toHaveLength(LOCAL_TOOLS.length + SERVER_TOOLS.length);
    for (const tool of tools) {
      // The schema a client is shown says no other argument is accepted
      expect(tool.inputSchema.additionalProperties, tool.name).toBe(false);
      // and a call that carries one is refused before the tool runs, naming it
      const result = await client.callTool({ name: tool.name, arguments: { not_an_argument: true } });
      expect(result.isError, tool.name).toBe(true);
      expect((result.content as Array<{ text: string }>)[0]!.text, tool.name).toContain('not_an_argument');
    }
  });

  it('says of every tool what it does to what it touches, so a client can run what only reads without asking', async () => {
    const { tools } = await client.listTools();
    const nature = (t: (typeof tools)[number]) => (t.annotations?.readOnlyHint ? 'reads' : t.annotations?.destructiveHint ? 'removes' : 'writes');
    for (const tool of tools) {
      expect(tool.title, tool.name).toMatch(/^[A-Z][a-z ]+$/);
      expect(tool.annotations, tool.name).toMatchObject({ readOnlyHint: expect.any(Boolean), destructiveHint: expect.any(Boolean), openWorldHint: expect.any(Boolean) });
      expect(tool._meta?.[WHERE], tool.name).toBe(LOCAL_TOOLS.includes(tool.name) ? 'this machine' : 'server');
      expect(Boolean(tool._meta?.[ROLE]), tool.name).toBe(SERVER_TOOLS.includes(tool.name));
    }
    expect(Object.fromEntries(tools.filter((t) => nature(t) !== 'reads').map((t) => [t.name, nature(t)]))).toEqual({
      write_fix: 'writes', decide_opportunities: 'writes', undo_decisions: 'writes', start_analysis: 'writes', register_webhook: 'writes', manage_webhook: 'removes',
    });
  });

  it('is what the website and this package\'s README say it is (run apps/website/scripts/references.mjs after a change)', async () => {
    const reference = await buildReference();
    const file = (path: string) => readFileSync(resolve(__dirname, '../../../..', path), 'utf8');
    expect(JSON.parse(file('apps/website/src/data/mcp.json'))).toEqual(JSON.parse(JSON.stringify(reference)));
    const readme = file('apps/mcp/README.md');
    const rows = [...readme.matchAll(/^\| `([a-z_]+)` \|.*?(?:\| (viewer|analyst|admin) \|)?$/gm)].map(([, name = '', role]) => [name, role]);
    const tools = new Map(rows);
    for (const tool of reference.tools) expect([tool.name, tools.get(tool.name)]).toEqual([tool.name, tool.role]);
    expect(readme).toContain(`${reference.tools.length} tools, ${reference.resources.length} resources and ${reference.prompts.length} prompts`);
  });

  it('a filter a tool does not have is refused beside arguments it does take (the report is not answered whole as if filtered)', async () => {
    const result = await client.callTool({ name: 'export_report', arguments: { format: 'markdown', sections: ['gate'] } });
    expect(result.isError).toBe(true);
    const text = (result.content as Array<{ text: string }>)[0]!.text;
    expect(text).toContain('export_report');
    expect(text).toContain('sections');
  });

  it('says in each server-backed tool\'s description that it reads a Recurrsive server', async () => {
    const { tools } = await client.listTools();
    for (const tool of tools.filter((t) => SERVER_TOOLS.includes(t.name))) {
      expect(tool.description, tool.name).toMatch(/Recurrsive server/);
    }
    for (const tool of tools.filter((t) => LOCAL_TOOLS.includes(t.name))) {
      expect(tool.description, tool.name).not.toMatch(/Recurrsive server/);
    }
  });

  it('every local tool that reads an analysis answers, before any, with one error that says what to do', async () => {
    // The least each tool's schema accepts: what it would be asked before the assistant has analyzed anything
    const least: Record<string, Record<string, unknown>> = {
      get_opportunity_detail: { id: 'x' }, query_graph: { query: 'x' }, get_entity: { entity: 'x' },
      trace_dependency: { entity: 'x' }, explain_entity: { entity: 'x' }, analyze_impact: { entity: 'x' },
      search_graph: { query: 'x' },
    };
    // check_change judges a repository, not an analysis: before any, it asks for the repository's path
    const change = await client.callTool({ name: 'check_change', arguments: {} });
    expect((change.content as Array<{ text: string }>)[0]!.text).toBe('Give the path of the repository to judge (no project is analyzed in this session).');
    for (const name of LOCAL_TOOLS.filter((t) => t !== 'analyze_project' && t !== 'check_change')) {
      const result = await client.callTool({ name, arguments: least[name] ?? {} });
      expect(result.isError, name).toBe(true);
      expect((result.content as Array<{ text: string }>)[0]!.text, name).toBe('No analysis has been run yet. Use the "analyze_project" tool first.');
    }
  });

  it('analyze_project of a directory that does not exist is an error that names it', async () => {
    const result = await client.callTool({ name: 'analyze_project', arguments: { path: '/nowhere/at/all' } });
    expect(result.isError).toBe(true);
    expect((result.content as Array<{ text: string }>)[0]!.text).toContain('/nowhere/at/all');
  });

  it('registers exactly the local and server-backed resources', async () => {
    const { resources } = await client.listResources();
    expect(resources.map((r) => r.uri).sort()).toEqual([...LOCAL_RESOURCES, ...SERVER_RESOURCES].sort());
    const { resourceTemplates } = await client.listResourceTemplates();
    expect(resourceTemplates.map((t) => t.uriTemplate).sort()).toEqual(PROJECT_PAGES);
    for (const r of [...resources, ...resourceTemplates]) {
      expect(r.mimeType, r.name).toBe('text/markdown');
      expect(r.description?.length ?? 0, r.name).toBeGreaterThan(30);
    }
  });

  it('answers the local resources before any analysis with what to do', async () => {
    for (const uri of LOCAL_RESOURCES) {
      const { contents } = await client.readResource({ uri });
      expect((contents[0] as { text: string }).text, uri).toBe('No analysis has been run yet. Use the "analyze_project" tool first.');
    }
  });

  it('registers exactly the prompts', async () => {
    const { prompts } = await client.listPrompts();
    expect(prompts.map((p) => p.name).sort()).toEqual([...PROMPTS].sort());
  });

  it('only points the assistant at tools that exist', async () => {
    const tools = new Set((await client.listTools()).tools.map((t) => t.name));
    const { prompts } = await client.listPrompts();
    for (const prompt of prompts) {
      // Every argument is a person's to leave out: the job is clear without one
      expect((prompt.arguments ?? []).filter((a) => a.required), prompt.name).toEqual([]);
      const { messages } = await client.getPrompt({ name: prompt.name });
      expect(namedIn(messages.map((m) => (m.content.type === 'text' ? m.content.text : '')).join('\n')).filter((name) => !tools.has(name)), prompt.name).toEqual([]);
    }
    const told = client.getInstructions() ?? '';
    expect(told).toContain('analyze_project first');
    expect(namedIn(told).filter((name) => !tools.has(name))).toEqual([]);
  });
});

describe('the recurrsive-mcp binary over stdio', () => {
  it.each([['the newest version', { pin: '2026-07-28' }], ['an earlier version', 'legacy']] as const)('starts, lists its tools and explains an unreachable server, to a client of %s', async (_name, mode) => {
    const probe = createNetServer();
    await new Promise<void>((r) => probe.listen(0, '127.0.0.1', () => r()));
    const { port } = probe.address() as AddressInfo;
    await new Promise<void>((r) => probe.close(() => r()));

    const transport = new StdioClientTransport({
      command: process.execPath,
      args: [resolve(__dirname, '../../dist/bin.js')],
      env: { RECURRSIVE_API_URL: `http://127.0.0.1:${port}`, RECURRSIVE_API_KEY: 'unused' },
      stderr: 'pipe',
    });
    const stdioClient = new Client({ name: 'stdio-test', version: '1.0.0' }, { versionNegotiation: { mode } });
    await stdioClient.connect(transport);
    try {
      expect(stdioClient.getServerVersion()).toMatchObject({ name: 'recurrsive', version: VERSION });
      const { tools } = await stdioClient.listTools();
      expect(tools).toHaveLength(LOCAL_TOOLS.length + SERVER_TOOLS.length);
      const result = await stdioClient.callTool({ name: 'list_projects', arguments: {} });
      expect(result.isError).toBe(true);
      expect((result.content as Array<{ text: string }>)[0]!.text).toContain(`The Recurrsive server at http://127.0.0.1:${port} could not be reached`);
    } finally {
      await stdioClient.close();
    }
  }, 30_000);
});
