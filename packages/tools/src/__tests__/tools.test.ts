import { describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { connection, defineTool, describeApiError, ofProject, onServer, serverTools, textResult, through, type Connection, type ServerAnswer, type ServerRequest, type Tool } from '../index.js';
import { PRODUCT } from '#core';

/** A connection that answers what it is given, and remembers what it was asked. */
function answering(answer: Partial<ServerAnswer> & { body?: unknown }, its: Partial<Connection> = {}): Connection & { asked: ServerRequest[] } {
  const asked: ServerRequest[] = [];
  return {
    address: 'https://api.example.com',
    as: 'person',
    ...its,
    asked,
    send: (request) => {
      asked.push(request);
      return Promise.resolve({ status: answer.status ?? 200, statusText: '', text: answer.text ?? JSON.stringify(answer.body ?? { data: [] }) });
    },
  };
}

const named = (name: string): Tool => {
  const tool = serverTools().find((t) => t.name === name);
  if (!tool) throw new Error(`no tool ${name}`);
  return tool;
};
const said = async (work: Promise<{ content: Array<{ text: string }> }>): Promise<string> => (await work).content[0]!.text;

describe('a tool', () => {
  it('takes the arguments it declares and no others, and says what it needs of whoever calls it', async () => {
    const tools: Tool[] = [];
    const box = { add: (tool: Tool) => void tools.push(tool) };
    defineTool(box, 'list_things', onServer('admin'), 'Lists things.', { limit: z.number().optional() }, ({ limit }) => Promise.resolve(textResult(String(limit))));
    const [tool] = tools;
    expect(tool).toMatchObject({ name: 'list_things', title: 'List things', description: 'Lists things. Needs an admin.' });
    expect(await said(tool!.run({ limit: 3 }))).toBe('3');
    await expect(tool!.run({ limit: 3, color: 'red' })).rejects.toThrow(/color/);
  });

  it('about a project takes which, and its handler never sees it: the connection is about that one', async () => {
    const tools: Tool[] = [];
    defineTool({ add: (tool) => void tools.push(tool) }, 'read_it', ofProject('viewer'), 'Reads it.', { a: z.string() }, (args) => Promise.resolve(textResult(JSON.stringify([args, connection().project]))));
    const read = (args: unknown) => through(answering({}, { project: 'mine' }), () => said(tools[0]!.run(args)));
    expect(await read({ a: 'x', project: 'other' })).toBe('[{"a":"x"},"other"]');
    expect(await read({ a: 'x' })).toBe('[{"a":"x"},"mine"]');
    await expect(read({ a: 'x', project: 'other', b: 1 })).rejects.toThrow(/"b"/);
  });
});

describe('a connection', () => {
  it('is the one the work was given, its project named in every request about one, and two at once keep apart', async () => {
    const [one, two] = [answering({}, { project: 'one' }), answering({}, { project: 'two' })];
    await Promise.all([
      through(one, () => named('what_next').run({})),
      through(two, () => named('what_next').run({ project: 'three' })),
      through(two, () => named('list_findings').run({ rule: 'a.b' })),
    ]);
    expect(one.asked.map((r) => r.path)).toEqual(['/api/v1/inbox?project=one']);
    expect(two.asked.map((r) => r.path).sort()).toEqual(['/api/v1/findings?limit=20&rule=a.b&project=two', '/api/v1/inbox?project=three']);
  });

  it('a repository that is no project yet is analyzed without the connection\'s project named beside it', async () => {
    const its = answering({ body: { data: {} } }, { project: 'mine' });
    await through(its, () => named('start_analysis').run({ repository: 'https://github.com/acme/app' }));
    await through(its, () => named('start_analysis').run({}));
    expect(its.asked.map(({ path, body }) => [path, body])).toEqual([
      ['/api/v1/analyze?project=', '{"gitUrl":"https://github.com/acme/app"}'],
      ['/api/v1/analyze?project=mine', '{}'],
    ]);
  });
});

describe('what went wrong', () => {
  const refused = (status: number, code: string, message: string) => ({ status, body: { code, message } });

  it('is said to a person without the variables of a process they do not have', async () => {
    const all = await Promise.all([
      refused(404, 'UNKNOWN_PROJECT', 'No project'), refused(400, 'PROJECT_REQUIRED', 'This server has 2 projects.'), refused(404, 'NO_ANALYSIS', 'None'),
      refused(401, 'UNAUTHORIZED', 'Sign in'), refused(403, 'FORBIDDEN', 'Not allowed'), refused(500, 'X', 'Failed'),
    ].map((answer) => through(answering(answer), () => said(named('what_next').run({})))));
    for (const text of all) {
      expect(text).toMatch(/^Error: could not get what to do next\. /);
      expect(text).not.toMatch(new RegExp(`${PRODUCT.settings}|MCP`));
    }
    expect(all[4]).toContain('an admin can give another under Settings → Users');
  });

  it('is said to an agent with what its person does about it: sign in on this computer, or a key for the program', async () => {
    const text = await through(answering(refused(401, 'UNAUTHORIZED', 'Sign in'), { as: 'none' }), () => said(named('list_projects').run({})));
    expect(text).toContain(`Nobody is signed in to it on this computer: the person runs \`${PRODUCT.command} login <address of its dashboard>\` in a terminal, once.`);
    expect(text).toContain(`Or set ${PRODUCT.setting('API_KEY')} in the MCP server's environment`);
    const over = await through(answering(refused(401, 'UNAUTHORIZED', 'Signed out'), { as: 'login' }), () => said(named('list_projects').run({})));
    expect(over).toContain(`The sign-in kept on this computer is over: the person runs \`${PRODUCT.command} login\` in a terminal again.`);
    const revoked = await through(answering(refused(401, 'UNAUTHORIZED', 'Sign in'), { as: PRODUCT.setting('API_KEY') }), () => said(named('list_projects').run({})));
    expect(revoked).toContain(`The server rejected the credentials in ${PRODUCT.setting('API_KEY')}`);
  });

  it('is never asked as the computer it runs on, where the work was given no connection', async () => {
    vi.stubEnv(PRODUCT.setting('API_KEY'), 'rk_of_this_computer');
    await expect(named('list_projects').run({})).rejects.toThrow('This work was given no connection to a server.');
    vi.unstubAllEnvs();
  });

  it('names the address when nothing answers there', async () => {
    const its = { ...answering({}), send: () => Promise.reject(new TypeError('fetch failed', { cause: new Error('connect ECONNREFUSED') })) };
    expect(await through(its, () => said(named('list_projects').run({})))).toBe(`Error: could not list projects. The ${PRODUCT.name} server at https://api.example.com could not be reached (connect ECONNREFUSED).`);
    expect(await through(its, () => Promise.resolve(describeApiError(new Error('odd'), 'read it')))).toBe('Error: could not read it. odd');
  });
});

describe('what a call is, in words', () => {
  const says = (name: string, args: unknown): string => named(name).says(args);

  it('says what is looked at, and what a change would do, in the words of its button', () => {
    expect(says('list_findings', { severity: 'high', path: 'src/db.ts' })).toBe('Findings: high, src/db.ts');
    expect(says('list_findings', { project: 'app' })).toBe('Findings');
    expect(says('trace_entity', { entity: 'src/db.ts' })).toBe('What depends on src/db.ts');
    expect(says('decide_opportunities', { ids: ['a', 'b'], status: 'accepted' })).toBe('Accept 2 opportunities');
    expect(says('decide_opportunities', { ids: ['a'], status: 'rejected', false_positive: true })).toBe('Reject 1 opportunity: wrong here');
    expect(says('start_analysis', { project: 'app' })).toBe('Analyze app again');
    // The address of a channel lets anyone post there: its host is enough
    expect(says('add_webhook', { url: 'https://hooks.example.com/services/T0/secret' })).toBe('Post what happens to hooks.example.com');
    expect(says('manage_webhook', { webhook_id: 'wh_1', action: 'delete' })).toBe('Delete the webhook wh_1');
  });

  it('is said by every tool in words of its own, not by its name', () => {
    const least: Record<string, unknown> = {
      get_project: { id: 'x' }, get_opportunity: { id: 'x' }, write_fix: { id: 'x' }, decide_opportunities: { ids: ['x'], status: 'accepted' }, undo_decisions: { ids: ['x'] },
      get_entity: { entity: 'x' }, trace_entity: { entity: 'x' }, search: { query: 'x' }, get_report: { format: 'json' },
      add_webhook: { url: 'https://x.example' }, manage_webhook: { webhook_id: 'x', action: 'test' },
    };
    for (const tool of serverTools()) expect(tool.says(least[tool.name] ?? {}), tool.name).not.toBe(tool.title);
  });
});
