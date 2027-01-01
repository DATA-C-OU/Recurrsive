/**
 * Every system a team works in, by the one contract they fulfill: an issue
 * is opened, told of what changed, set aside, taken on again and closed as
 * done, in the words and by the ways of each. What each is asked, and what
 * the stand-ins answer, is held to the description its maker publishes.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { asking, repositoryAt } from '../connections/accounts.js';
import { reasonIn } from '../connections/answers.js';
import { QUESTIONS } from '../connections/linear.js';
import type { Ask, Place, SystemId, Use } from '../connections/system.js';
import { SYSTEMS, systemOf } from '../connections/systems.js';
import { asDocument, asMarkdown, code, link, strong, theirs, type Words } from '../connections/words.js';
import { startTeamSystem, type TeamSystem } from './helpers/team-system.js';

beforeEach(() => vi.stubEnv('OUTBOUND_ALLOW_PRIVATE', 'true')); // the stand-ins listen on 127.0.0.1
afterEach(() => vi.unstubAllEnvs());

const HOST = 'team.example.test';
const PLACES: Record<SystemId, string> = { github: 'org/shop', gitlab: 'org/shops/shop', jira: 'SHOP', linear: 'team-1' };
const WORDS: Words = [
  { points: [['The query holds `req.query.name` as text']] },
  [strong('Where'), ' (1 place)'],
  { points: [[code('src/a.ts:6', 'https://code.example.test/a')]] },
  [link('The opportunity', 'https://app.example.test/o/1'), '.'],
  { aside: ['Opened because it was taken on.'] },
];

/** What each system calls an issue that is worked, done, and set aside. */
const STATES: Record<SystemId, { open: string; completed: string; not_planned: string }> = {
  github: { open: 'open', completed: 'closed as completed', not_planned: 'closed as not_planned' },
  gitlab: { open: 'open', completed: 'closed', not_planned: 'closed' },
  jira: { open: 'To Do', completed: 'Done', not_planned: "Won't do" },
  linear: { open: 's-todo', completed: 's-done', not_planned: 's-canceled' },
};

describe.each(SYSTEMS.map((s) => [s.name, s.id] as const))('%s', (_name, id) => {
  const system = systemOf(id);
  const place: Place = { system: id, host: HOST, at: PLACES[id], name: 'Shop' };
  let api: TeamSystem;
  let ask: (use: Use) => Ask;
  beforeEach(async () => {
    api = await startTeamSystem(id);
    ask = (use) => asking({ system: id, host: HOST, token: 'a-token-of-theirs', email: 'ana@example.test', apiUrl: api.url }, use, place);
  });
  afterEach(() => { api.close(); expect(api.wrong).toEqual([]); });

  it('says whose the token is', async () => {
    expect((await system.who(ask('issues'), HOST)).name).not.toBe('its owner');
  });

  it('has an issue opened, told, set aside, taken on again and done', async () => {
    const tracker = system.issues!;
    expect(await tracker.look(ask('issues'), place)).toMatchObject({ public: false });
    const opened = await tracker.open(ask('issues'), place, { title: 'SQL built from request input', words: WORDS, isPrivate: false });
    expect(opened.label).toMatch(/^(?:#|SHOP-|SHO-)1$/);
    expect(opened.url).toMatch(/^https:\/\//);
    const kept = api.issues.get(opened.id)!;
    expect(kept).toMatchObject({ title: 'SQL built from request input', isPrivate: false });
    for (const part of ['req.query.name', 'src/a.ts:6', 'https://code.example.test/a', 'https://app.example.test/o/1', 'Opened because it was taken on.']) expect(kept.text).toContain(part);

    await tracker.say(ask('issues'), place, opened.id, [['Progress: 3 → 1 occurrences.']]);
    expect(kept.said.at(-1)).toContain('Progress: 3 → 1 occurrences.');
    for (const to of ['not_planned', 'open', 'completed'] as const) {
      await tracker.settle(ask('issues'), place, opened.id, to);
      expect(kept.state, to).toBe(STATES[id][to]);
    }
  });

  it('says what a token lacks, and for what', async () => {
    api.refuse.status = 403;
    const refused = await system.issues!.look(ask('issues'), place).then(() => null, (err: Error) => err);
    expect(refused).toMatchObject({ code: 'CONNECTION_REFUSED', message: expect.stringContaining(`the token cannot reach the issues of Shop (it needs ${system.needs.issues})`) });
    api.refuse.status = 401;
    expect(await system.who(asking({ system: id, host: HOST, token: 'wrong-token', apiUrl: api.url }), HOST).then(() => null, (err: Error) => err.message)).toContain('it does not take the token');
  });
});

describe('what only some systems do', () => {
  const at = (id: SystemId, api: TeamSystem): [Ask, Place] => { const place = { system: id, host: HOST, at: PLACES[id], name: 'Shop' }; return [asking({ system: id, host: HOST, token: 'a-token-of-theirs', email: 'ana@example.test', apiUrl: api.url }, 'issues', place), place]; };

  it('GitLab keeps an issue for the team alone in a project anyone reads', async () => {
    const api = await startTeamSystem('gitlab');
    api.publicPlaces.add(PLACES.gitlab);
    const [ask, place] = at('gitlab', api);
    expect(await systemOf('gitlab').issues!.look(ask, place)).toMatchObject({ public: true });
    const { id } = await systemOf('gitlab').issues!.open(ask, place, { title: 'A weakness', words: WORDS, isPrivate: true });
    expect(api.issues.get(id)).toMatchObject({ isPrivate: true });
    expect(SYSTEMS.filter((s) => s.issues?.keepsPrivate).map((s) => s.id)).toEqual(['gitlab']);
    api.close();
  });

  it('Jira says which fields of its own an issue needs before one is opened, and whether strangers read the project', async () => {
    const api = await startTeamSystem('jira');
    const [ask, place] = at('jira', api);
    api.publicPlaces.add('SHOP');
    expect(await systemOf('jira').issues!.look(ask, place)).toEqual({ public: true });
    api.asksAlso = 'Cost center';
    await expect(systemOf('jira').issues!.look(ask, place)).rejects.toThrow('An issue in Shop needs more than a summary and a description (Task asks for Cost center; Bug asks for Cost center)');
    expect(api.wrong).toEqual([]);
    api.close();
  });

  it('leave an issue where somebody has moved it already', async () => {
    for (const id of ['jira', 'linear'] as const) {
      const api = await startTeamSystem(id);
      const [ask, place] = at(id, api);
      const tracker = systemOf(id).issues!;
      const opened = await tracker.open(ask, place, { title: 'x', words: WORDS, isPrivate: false });
      await tracker.settle(ask, place, opened.id, 'completed');
      const before = api.received.length;
      await tracker.settle(ask, place, opened.id, 'completed');
      expect(api.received.slice(before).filter((r) => r.method !== 'GET' && !String(r.body?.['query'] ?? '').startsWith('query'))).toEqual([]);
      api.close();
    }
  });

  it('Linear is asked nothing the kept questions do not hold', () => {
    expect(QUESTIONS.length).toBe(7);
  });
});

describe('what is said in another system', () => {
  it('is Markdown, with code between more backticks than it holds', () => {
    expect(asMarkdown(WORDS)).toBe('- The query holds `req.query.name` as text\n\n**Where** (1 place)\n\n- [`src/a.ts:6`](https://code.example.test/a)\n\n[The opportunity](https://app.example.test/o/1).\n\n---\n_Opened because it was taken on._');
    expect(asMarkdown([[code('a`b')], theirs('fixes #7 in `#7`')])).toBe('``a`b``\n\nfixes #\u200b7 in `#7`');
  });

  it('is a document of Atlassian\'s, where code takes no other mark than a link', () => {
    const { content } = asDocument(WORDS);
    expect(content!.map((node) => node.type)).toEqual(['bulletList', 'paragraph', 'bulletList', 'paragraph', 'rule', 'paragraph']);
    expect(content![2]!.content![0]!.content![0]!.content).toEqual([{ type: 'text', text: 'src/a.ts:6', marks: [{ type: 'code' }, { type: 'link', attrs: { href: 'https://code.example.test/a' } }] }]);
    expect(content![5]!.content![0]!.marks).toEqual([{ type: 'em' }]);
  });
});

it('a refusal is read wherever its system puts it', () => {
  expect(reasonIn({ message: 'Validation Failed', errors: [{ message: 'A pull request exists' }] })).toEqual(['Validation Failed', 'A pull request exists']);
  expect(reasonIn({ message: { source_branch: ['does not exist'] } })).toEqual(['does not exist']);
  expect(reasonIn({ errorMessages: [], errors: { summary: 'You must specify a summary' } })).toEqual(['You must specify a summary']);
  expect(reasonIn({ error: 'insufficient_scope', error_description: 'The request requires higher privileges' })).toEqual(['insufficient_scope', 'The request requires higher privileges']);
  expect(reasonIn('<html>')).toEqual(['<html>']);
  expect(reasonIn(null)).toEqual([]);
});

it('a repository is in the system its host was connected as, or its name says', () => {
  const at = (address: string, ...accounts: Array<Pick<Place, 'system' | 'host'>>) => { const its = repositoryAt(address, accounts); return its && `${its.system} ${its.host} ${its.at}`; };
  expect(at('https://github.com/org/app.git')).toBe('github github.com org/app');
  expect(at('git@gitlab.com:org/group/app.git')).toBe('gitlab gitlab.com org/group/app');
  expect(at('https://gitlab.example.com/org/app')).toBe('gitlab gitlab.example.com org/app');
  expect(at('https://code.example.com/org/app')).toBeNull();
  expect(at('https://code.example.com/org/app', { system: 'gitlab', host: 'code.example.com' })).toBe('gitlab code.example.com org/app');
  expect(at('https://bitbucket.org/org/app')).toBeNull();
  expect(at('https://github.com/org/group/app')).toBeNull();
  expect(at('/srv/app')).toBeNull();
});
