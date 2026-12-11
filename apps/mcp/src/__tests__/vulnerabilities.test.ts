/**
 * `analyze_project` with `lookup_vulnerabilities`: a real MCP client drives
 * the server over an in-memory transport, and the shared engine analyses a
 * small project with a lockfile. Only the advisory database is replaced:
 * `fetch` answers as osv.dev's API documents, the network boundary.
 */

import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { createServer } from '../server.js';
import { state } from '../state.js';

let client: Client;
let dir: string;
const asked: string[] = [];

const ADVISORY = {
  id: 'GHSA-35jh-r3h4-6jhm',
  summary: 'Command Injection in lodash',
  database_specific: { severity: 'HIGH' },
  affected: [{ package: { ecosystem: 'npm', name: 'lodash' }, ranges: [{ type: 'SEMVER', events: [{ introduced: '0' }, { fixed: '4.17.21' }] }] }],
};

const osv = (async (input: string | URL | Request, init?: RequestInit) => {
  const url = String(input);
  if (!url.startsWith('https://api.osv.dev/')) return new Response('not the advisory database', { status: 404 });
  if (url.endsWith('/v1/querybatch')) {
    const queries = (JSON.parse(String(init?.body)) as { queries: Array<{ package: { name: string }; version: string }> }).queries;
    asked.push(...queries.map((q) => `${q.package.name}@${q.version}`));
    return Response.json({ results: queries.map((q) => (q.package.name === 'lodash' && q.version === '4.17.20' ? { vulns: [{ id: ADVISORY.id, modified: '2026-01-01T00:00:00Z' }] } : {})) });
  }
  return Response.json(ADVISORY);
}) as typeof fetch;

async function callTool(name: string, args: Record<string, unknown> = {}): Promise<{ text: string; isError: boolean }> {
  const result = await client.callTool({ name, arguments: args });
  return { text: (result.content as Array<{ text: string }>)[0]!.text, isError: result.isError === true };
}

beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), 'recurrsive-mcp-vulns-'));
  await mkdir(join(dir, 'src'));
  await writeFile(join(dir, 'package.json'), JSON.stringify({ name: 'shop', version: '1.0.0', private: true, dependencies: { lodash: '^4.17.20' } }, null, 2));
  await writeFile(join(dir, 'package-lock.json'), JSON.stringify({
    name: 'shop', lockfileVersion: 3,
    packages: { '': { name: 'shop', version: '1.0.0' }, 'node_modules/lodash': { version: '4.17.20' } },
  }, null, 2));
  await writeFile(join(dir, 'src', 'index.ts'), "import { template } from 'lodash';\nexport const page = (name: string): string => template('<%= name %>')({ name });\n");
  vi.stubGlobal('fetch', osv);
  const server = createServer();
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  await server.connect(serverTransport);
  client = new Client({ name: 'vulnerabilities-test', version: '1.0.0' });
  await client.connect(clientTransport);
}, 30_000);

afterAll(async () => {
  await client.close();
  await state.dispose();
  vi.unstubAllGlobals();
  await rm(dir, { recursive: true, force: true });
});

describe('analyze_project and known vulnerabilities', () => {
  it('asks nothing unless asked to', async () => {
    const { text, isError } = await callTool('analyze_project', { path: dir });
    expect(isError, text).toBe(false);
    expect(asked).toEqual([]);
    expect(text).not.toContain('**Asked:**');
    expect(text).not.toContain('known vulnerabilities');
  }, 60_000);

  it('asks when told to, says what was asked and ranks what is found', async () => {
    const { text, isError } = await callTool('analyze_project', { path: dir, lookup_vulnerabilities: true });
    expect(isError, text).toBe(false);
    expect(asked).toEqual(['lodash@4.17.20', 'lodash@4.17.21']);
    expect(text).toContain('osv.dev was asked about 1 installed package version: 1 has known vulnerabilities.');
    expect(text).toContain('Installed packages with known vulnerabilities');
    const list = await callTool('get_opportunities', { top_n: 20 });
    expect(list.text).toContain('`lodash` 4.17.20 has 1 known vulnerability: GHSA-35jh-r3h4-6jhm (high): Command Injection in lodash. Version 4.17.21 is the first that fixes it.');
  }, 60_000);

  it('refuses a value that is not yes or no', async () => {
    const { isError } = await callTool('analyze_project', { path: dir, lookup_vulnerabilities: 'please' }).catch(() => ({ text: '', isError: true }));
    expect(isError).toBe(true);
  });
});
