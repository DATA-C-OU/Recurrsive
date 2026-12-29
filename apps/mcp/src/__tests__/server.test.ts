/**
 * The MCP server as a client sees it (no mocks): the real SDK over an
 * in-memory transport. Checks the server's identity, the exact catalog of
 * tools, resources and prompts, that every tool describes itself and its
 * input, that the server-backed ones say they read a server, what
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
import { PRODUCT, VERSION } from '#core';
import { buildReference } from '../../scripts/reference.mjs';
import { createServer } from '../server.js';
import { ROLE, WHERE } from '#tools/mcp';

/** Tools that run the engine in the MCP process. */
const LOCAL_TOOLS = [
  'analyze_here', 'list_opportunities_here', 'get_opportunity_here', 'list_entities_here', 'get_health_here',
  'map_system_here', 'list_findings_here', 'get_entity_here', 'trace_entity_here', 'explain_entity_here',
  'what_next_here', 'check_gate_here', 'check_change_here',
];

/** Tools that call the server's API (exercised in server-backed.test.ts). */
const SERVER_TOOLS = [
  'list_projects', 'get_project', 'compare_projects', 'get_brief', 'what_next', 'check_gate',
  'list_opportunities', 'get_opportunity', 'write_fix', 'decide_opportunities', 'undo_decisions',
  'list_findings', 'get_health', 'list_rules', 'get_production',
  'map_system', 'get_entity', 'trace_entity',
  'get_timeline', 'compare_analyses',
  'search', 'list_audit_events',
  'get_report',
  'start_analysis', 'get_analysis_status',
  'list_webhooks', 'add_webhook', 'manage_webhook',
];

const LOCAL_RESOURCES = [
  `${PRODUCT.scheme}health/latest`, `${PRODUCT.scheme}opportunities/top`, `${PRODUCT.scheme}graph/summary`,
  `${PRODUCT.scheme}report/latest`, `${PRODUCT.scheme}gate/verdict`,
];

const SERVER_RESOURCES = [
  `${PRODUCT.scheme}webhooks/status`, `${PRODUCT.scheme}platform/status`, `${PRODUCT.scheme}projects/list`, `${PRODUCT.scheme}projects/comparison`,
];

/** What there is of every project, each listed by the project's name once a server answers. */
const PROJECT_PAGES = [`${PRODUCT.scheme}projects/{project}/summary`, `${PRODUCT.scheme}projects/{project}/timeline`];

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
  it('identifies itself as <product> with the product version', () => {
    expect(client.getServerVersion()).toMatchObject({ name: PRODUCT.id, version: VERSION });
  });

  it('registers exactly the local and server-backed tools', async () => {
    const { tools } = await client.listTools();
    expect(tools.map((t) => t.name).sort()).toEqual([...LOCAL_TOOLS, ...SERVER_TOOLS].sort());
  });

  it('calls one question by one name: what works on a directory here ends in _here, and a server is asked by the same name without it', async () => {
    const { tools } = await client.listTools();
    for (const t of tools) expect(t.name.endsWith('_here'), t.name).toBe(t._meta?.[WHERE] === 'this machine');
    const byName = new Map(tools.map((t) => [t.name, Object.keys(t.inputSchema.properties ?? {})]));
    const both = tools.flatMap((t) => { const other = byName.get(t.name.replace(/_here$/, '')); return t.name.endsWith('_here') && other ? [{ name: t.name, here: byName.get(t.name)!, there: other }] : []; });
    expect(both.length).toBeGreaterThan(8);
    // And takes what it takes there: an argument that is only here has to be one a server has no use for
    expect(both.flatMap(({ name, here, there }) => here.filter((arg) => !there.includes(arg)).map((arg) => `${name} ${arg}`))).toEqual([]);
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
      write_fix: 'writes', decide_opportunities: 'writes', undo_decisions: 'writes', start_analysis: 'writes', add_webhook: 'writes', manage_webhook: 'removes',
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
    const result = await client.callTool({ name: 'get_report', arguments: { format: 'markdown', sections: ['gate'] } });
    expect(result.isError).toBe(true);
    const text = (result.content as Array<{ text: string }>)[0]!.text;
    expect(text).toContain('get_report');
    expect(text).toContain('sections');
  });

  it('says in each server-backed tool\'s description that it reads a server', async () => {
    const { tools } = await client.listTools();
    for (const tool of tools.filter((t) => SERVER_TOOLS.includes(t.name))) {
      expect(tool.description, tool.name).toMatch(new RegExp(`${PRODUCT.name} server`));
    }
    for (const tool of tools.filter((t) => LOCAL_TOOLS.includes(t.name))) {
      expect(tool.description, tool.name).not.toMatch(new RegExp(`${PRODUCT.name} server`));
    }
  });

  it('analyze_here of a directory that does not exist is an error that names it', async () => {
    const result = await client.callTool({ name: 'analyze_here', arguments: { path: '/nowhere/at/all' } });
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
    expect(told).toContain('the first question analyzes the repository you are in');
    expect(namedIn(told).filter((name) => !tools.has(name))).toEqual([]);
  });
});

describe('the mcp binary over stdio', () => {
  it.each([['the newest version', { pin: '2026-07-28' }], ['an earlier version', 'legacy']] as const)('starts, lists its tools and explains an unreachable server, to a client of %s', async (_name, mode) => {
    const probe = createNetServer();
    await new Promise<void>((r) => probe.listen(0, '127.0.0.1', () => r()));
    const { port } = probe.address() as AddressInfo;
    await new Promise<void>((r) => probe.close(() => r()));

    const transport = new StdioClientTransport({
      command: process.execPath,
      args: [resolve(__dirname, '../../dist/bin.js')],
      env: { [PRODUCT.setting('API_URL')]: `http://127.0.0.1:${port}`, [PRODUCT.setting('API_KEY')]: 'unused' },
      stderr: 'pipe',
    });
    const stdioClient = new Client({ name: 'stdio-test', version: '1.0.0' }, { versionNegotiation: { mode } });
    await stdioClient.connect(transport);
    try {
      expect(stdioClient.getServerVersion()).toMatchObject({ name: PRODUCT.id, version: VERSION });
      const { tools } = await stdioClient.listTools();
      expect(tools).toHaveLength(LOCAL_TOOLS.length + SERVER_TOOLS.length);
      const result = await stdioClient.callTool({ name: 'list_projects', arguments: {} });
      expect(result.isError).toBe(true);
      expect((result.content as Array<{ text: string }>)[0]!.text).toContain(`The ${PRODUCT.name} server at http://127.0.0.1:${port} could not be reached`);
    } finally {
      await stdioClient.close();
    }
  }, 30_000);
});
