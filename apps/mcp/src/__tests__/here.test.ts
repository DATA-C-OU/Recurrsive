/**
 * What `_here` means: the program is started where an agent works, and that is
 * the repository its local tools read, with nothing to set up first. The built
 * program over stdio, started in real directories; nothing is mocked.
 */

import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { execFileSync } from 'node:child_process';
import { cp, mkdtemp, realpath, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { Client } from '@modelcontextprotocol/client';
import { StdioClientTransport } from '@modelcontextprotocol/client/stdio';
import { ServerState } from '../state.js';
import { PRODUCT } from '#core';

const FIXTURE = resolve(__dirname, '../../../../packages/engine/src/__tests__/fixtures/sample-app');

let repository: string;
let elsewhere: string;
const open: Client[] = [];

beforeAll(async () => {
  repository = await realpath(await mkdtemp(join(tmpdir(), 'here-')));
  elsewhere = await realpath(await mkdtemp(join(tmpdir(), 'elsewhere-')));
  await cp(FIXTURE, repository, { recursive: true });
  execFileSync('git', ['init', '--quiet', repository]);
});

afterAll(async () => {
  await Promise.all(open.map((client) => client.close()));
  await rm(repository, { recursive: true, force: true });
  await rm(elsewhere, { recursive: true, force: true });
});

/** The program, started in a directory as an agent starts it. */
async function startedIn(cwd: string): Promise<{ ask: (name: string, args?: Record<string, unknown>) => Promise<{ said: string[]; isError: boolean }>; client: Client }> {
  const client = new Client({ name: 'here-test', version: '1.0.0' });
  await client.connect(new StdioClientTransport({
    command: process.execPath, args: [resolve(__dirname, '../../dist/bin.js')], cwd,
    env: { XDG_CACHE_HOME: process.env['XDG_CACHE_HOME'] ?? elsewhere }, stderr: 'ignore',
  }));
  open.push(client);
  return {
    client,
    ask: async (name, args = {}) => {
      const result = await client.callTool({ name, arguments: args });
      return { said: (result.content as Array<{ text: string }>).map((c) => c.text), isError: result.isError === true };
    },
  };
}

/** The local tools that answer from an analysis, with the least each accepts. */
const LEAST: Record<string, Record<string, unknown>> = {
  what_next_here: {}, check_gate_here: {}, get_health_here: {}, map_system_here: {}, list_opportunities_here: {}, list_findings_here: {},
  list_entities_here: {}, get_opportunity_here: { id: 'x' }, get_entity_here: { entity: 'x' }, trace_entity_here: { entity: 'x' }, explain_entity_here: { entity: 'x' },
};

describe('the tools that work here', () => {
  it('the first question analyzes the repository the agent is in, and its answer says so; the next reads that analysis', async () => {
    const { ask } = await startedIn(repository);
    // Three at once, as an agent asks them: one analysis answers all
    const first = await Promise.all([ask('what_next_here'), ask('get_health_here'), ask('list_findings_here')]);
    const made = first.map((answer) => { expect(answer.isError).toBe(false); expect(answer.said).toHaveLength(2); return answer.said[1]; });
    expect(made[0]).toContain(`From an analysis of ${repository}, made now in `);
    expect(new Set(made).size).toBe(1);
    expect(JSON.parse(first[0]!.said[0]!).next).toBeTruthy();

    const next = await ask('what_next_here');
    expect(next.said).toEqual([first[0]!.said[0]]);

    // Asked for by name, with no path either, it is made again, of the same directory
    expect((await ask('analyze_here')).said[0]).toContain(`**Project:** ${repository}`);
  }, 120_000);

  it('every one of them, and every resource, does', async () => {
    for (const [name, args] of Object.entries(LEAST)) {
      const { ask, client } = await startedIn(repository);
      const { said } = await ask(name, args);
      expect(said.at(-1), name).toContain(`From an analysis of ${repository}`);
      await client.close();
    }
    const { client } = await startedIn(repository);
    const { contents } = await client.readResource({ uri: `${PRODUCT.scheme}health/latest` });
    expect((contents[0] as { text: string }).text).toContain('Health');
    const { tools } = await client.listTools();
    expect(tools.filter((t) => t.name.endsWith('_here')).map((t) => t.name).sort()).toEqual([...Object.keys(LEAST), 'analyze_here', 'check_change_here'].sort());
  }, 240_000);

  it('started where there is no repository, each asks for a path and analyzes nothing', async () => {
    const { ask, client } = await startedIn(elsewhere);
    const why = `Not analyzed. Give the path of the project: this program was started in ${elsewhere}, which is not in a git repository.`;
    for (const [name, args] of Object.entries({ ...LEAST, check_change_here: {} })) {
      expect(await ask(name, args), name).toEqual({ said: [why], isError: true });
    }
    expect((await client.readResource({ uri: `${PRODUCT.scheme}health/latest` })).contents).toMatchObject([{ mimeType: 'text/plain', text: why }]);
    expect((await ask('analyze_here')).said[0]).toContain('Give the path of the project');

    // Given one, it is where the session works from then on
    expect((await ask('analyze_here', { path: repository })).isError).toBe(false);
    expect(await ask('check_gate_here')).toMatchObject({ isError: false, said: [expect.stringContaining('"summary"')] });
  }, 120_000);
});

describe('one analysis at a time', () => {
  it('a question asked during an analysis is answered from it, and one that fails leaves the one before standing', async () => {
    const state = new ServerState(repository);
    try {
      const [asked, answered] = await Promise.all([state.analyze(), state.analyzed()]);
      expect(answered).toBe(asked);
      const failing = state.analyze({ reasoning: true }); // no model's key here: it cannot explain anything
      const meanwhile = state.analyzed();
      await expect(failing).rejects.toThrow(PRODUCT.setting('LLM_API_KEY'));
      expect(await meanwhile).toBe(asked);
      expect(await state.analyzed()).toBe(asked);
    } finally {
      await state.dispose();
    }
  }, 60_000);

  it('works in a directory of a repository too, as the command line does', () => {
    const inside = join(repository, 'src');
    expect(new ServerState(inside).directory()).toBe(inside);
  });
});
