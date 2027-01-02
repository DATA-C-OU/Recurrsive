/**
 * Every system a team works in, by the one contract they fulfill: an issue
 * is opened, told of what changed, set aside, taken on again and closed as
 * done, in the words and by the ways of each. What each is asked, and what
 * the stand-ins answer, is held to the description its maker publishes.
 */

import { readFileSync } from 'node:fs';
import { TEAM_SYSTEMS, teamSystems } from '#core';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { asking, repositoryAt } from '../connections/accounts.js';
import { reasonIn } from '../connections/answers.js';
import { QUESTIONS } from '../connections/linear.js';
import type { Ask, Place, SystemId, Use } from '../connections/system.js';
import { SYSTEMS, systemOf } from '../connections/systems.js';
import { asDocument, asHtml, asMarkdown, code, link, strong, theirs, type Words } from '../connections/words.js';
import { startGitServer, type GitServer } from './helpers/git-server.js';
import { startTeamSystem, type TeamSystem } from './helpers/team-system.js';

beforeEach(() => vi.stubEnv('OUTBOUND_ALLOW_PRIVATE', 'true')); // the stand-ins listen on 127.0.0.1
afterEach(() => vi.unstubAllEnvs());

const HOST = 'team.example.test';
/** What each calls where work is tracked in it, and where code is reviewed: in none or both of the two. */
const PLACES: Record<Use, Partial<Record<SystemId, string>>> = {
  issues: { github: 'org/shop', gitlab: 'org/shops/shop', azure: 'Back office', jira: 'SHOP', linear: 'team-1' },
  reviews: { github: 'org/shop', gitlab: 'org/shops/shop', bitbucket: 'org/shop', azure: 'Back office/shop' },
};
const WORK = ['issues', 'reviews'] as const;
const WORDS: Words = [
  { points: [['The query holds `req.query.name` as text']] },
  [strong('Where'), ' (1 place)'],
  { points: [[code('src/a.ts:6', 'https://code.example.test/a')]] },
  [link('The opportunity', 'https://app.example.test/o/1'), '.'],
  { aside: ['Opened because it was taken on.'] },
];

/** What each system calls an issue that is worked, done, and set aside. */
const STATES: Partial<Record<SystemId, { open: string; completed: string; not_planned: string }>> = {
  github: { open: 'open', completed: 'closed as completed', not_planned: 'closed as not_planned' },
  gitlab: { open: 'open', completed: 'closed', not_planned: 'closed' },
  azure: { open: 'New', completed: 'Closed', not_planned: 'Closed' },
  jira: { open: 'To Do', completed: 'Done', not_planned: "Won't do" },
  linear: { open: 's-todo', completed: 's-done', not_planned: 's-canceled' },
};

/** A repository with a branch to put up for review. */
let git: GitServer;
beforeAll(async () => {
  git = await startGitServer({ 'README.md': '# Shop\n' });
  await git.commit({ 'README.md': '# The shop\n' }, 'a fix', 'a-fix');
});
afterAll(async () => { await git.close(); });

const at = (id: SystemId, use: Use, api: TeamSystem): [Ask, Place] => {
  const place: Place = { system: id, host: HOST, at: PLACES[use][id]!, name: 'Shop' };
  return [asking({ system: id, host: HOST, token: 'a-token-of-theirs', email: 'ana@example.test', apiUrl: api.url }, use, place), place];
};

describe.each(SYSTEMS.map((s) => [s.name, s.id] as const))('%s', (_name, id) => {
  const system = systemOf(id);
  let api: TeamSystem;
  beforeEach(async () => { api = await startTeamSystem(id, git.repository); });
  afterEach(() => { api.close(); expect(api.wrong).toEqual([]); });

  it('says whose the token is', async () => {
    const whose = asking({ system: id, host: HOST, token: 'a-token-of-theirs', email: 'ana@example.test', apiUrl: api.url });
    expect((await system.who(whose, HOST)).name).not.toBe('its owner');
    api.refuse.status = 401;
    expect(await system.who(whose, HOST).then(() => null, (err: Error) => err.message)).toContain('it does not take the token');
  });

  it('tracks work, reviews code or does both, as the pages say it does, and says what each needs of a token', () => {
    const does = WORK.filter((use) => system[use]);
    expect(TEAM_SYSTEMS.find((s) => s.id === id)).toEqual({ id, name: system.name, does });
    expect(WORK.filter((use) => system.needs[use])).toEqual(does);
    expect(WORK.filter((use) => PLACES[use][id])).toEqual(does);
  });

  it.runIf(system.issues)('has an issue opened, told, set aside, taken on again and done', async () => {
    const tracker = system.issues!;
    const [ask, place] = at(id, 'issues', api);
    expect(await tracker.look(ask, place)).toMatchObject({ public: false });
    const opened = await tracker.open(ask, place, { title: 'SQL built from request input', words: WORDS, isPrivate: false });
    expect(opened.label).toMatch(/^(?:#|SHOP-|SHO-)1$/);
    expect(opened.url).toMatch(/^https:\/\//);
    const kept = api.issues.get(opened.id)!;
    expect(kept).toMatchObject({ title: 'SQL built from request input', isPrivate: false });
    for (const part of ['req.query.name', 'src/a.ts:6', 'https://code.example.test/a', 'https://app.example.test/o/1', 'Opened because it was taken on.']) expect(kept.text).toContain(part);

    await tracker.say(ask, place, opened.id, [['Progress: 3 → 1 occurrences.']]);
    expect(kept.said.at(-1)).toContain('Progress: 3 → 1 occurrences.');
    for (const to of ['not_planned', 'open', 'completed'] as const) {
      await tracker.settle(ask, place, opened.id, to);
      expect(kept.state, to).toBe(STATES[id]![to]);
    }
    // Where somebody moved it already, it stays as they put it: nothing is written
    if (!tracker.places) return;
    const before = api.received.length;
    await tracker.settle(ask, place, opened.id, 'completed');
    expect(api.received.slice(before).filter((r) => r.method !== 'GET' && !String(r.body?.['query'] ?? '').startsWith('query'))).toEqual([]);
  });

  it.runIf(system.reviews)('has a branch put up for review', async () => {
    const [ask, place] = at(id, 'reviews', api);
    expect(await system.reviews!.look(ask, place)).toEqual({ public: false, branch: 'main' });
    const opened = await system.reviews!.open(ask, place, { from: 'a-fix', into: 'main', title: 'Fix: SQL built from request input', words: WORDS });
    expect(opened.label).toMatch(/^[#!]1$/);
    expect(opened.url).toMatch(/^https:\/\//);
    expect(api.reviews).toMatchObject([{ from: 'a-fix', into: 'main', title: 'Fix: SQL built from request input', text: expect.stringContaining('https://code.example.test/a') }]);
    api.publicPlaces.add(place.at.split('/')[0]!).add(place.at);
    expect(await system.reviews!.look(ask, place)).toMatchObject({ public: true });
    await expect(system.reviews!.open(ask, place, { from: 'not-pushed', into: 'main', title: 'x', words: WORDS })).rejects.toMatchObject({ code: 'CONNECTION_REFUSED' });
  });

  it.each(WORK.filter((use) => system[use]))('says what a token lacks for its %s', async (use) => {
    const [ask, place] = at(id, use, api);
    api.refuse.status = 403;
    const refused = await system[use]!.look(ask, place).then(() => null, (err: Error) => err);
    const what = use === 'issues' ? 'issues' : `${system.reviews!.calls}s`;
    expect(refused).toMatchObject({ code: 'CONNECTION_REFUSED', message: expect.stringContaining(`the token cannot reach the ${what} of Shop (it needs ${system.needs[use]})`) });
  });
});

describe('what only some systems do', () => {
  it('GitLab keeps an issue for the team alone in a project anyone reads', async () => {
    const api = await startTeamSystem('gitlab');
    const [ask, place] = at('gitlab', 'issues', api);
    api.publicPlaces.add(place.at);
    expect(await systemOf('gitlab').issues!.look(ask, place)).toMatchObject({ public: true });
    const { id } = await systemOf('gitlab').issues!.open(ask, place, { title: 'A weakness', words: WORDS, isPrivate: true });
    expect(api.issues.get(id)).toMatchObject({ isPrivate: true });
    expect(SYSTEMS.filter((s) => s.issues?.keepsPrivate).map((s) => s.id)).toEqual(['gitlab']);
    api.close();
  });

  it('Jira says which fields of its own an issue needs before one is opened, and whether strangers read the project', async () => {
    const api = await startTeamSystem('jira');
    const [ask, place] = at('jira', 'issues', api);
    api.publicPlaces.add('SHOP');
    expect(await systemOf('jira').issues!.look(ask, place)).toEqual({ public: true });
    api.asksAlso = 'Cost center';
    await expect(systemOf('jira').issues!.look(ask, place)).rejects.toThrow('An issue in Shop needs more than a summary and a description (Task asks for Cost center; Bug asks for Cost center)');
    expect(api.wrong).toEqual([]);
    api.close();
  });

  it('Azure DevOps opens the kind of work its project has, says what each asks for besides, and shows a stranger a page', async () => {
    const api = await startTeamSystem('azure');
    const [ask, place] = at('azure', 'issues', api);
    await systemOf('azure').issues!.open(ask, place, { title: 'x', words: [['<b>As it is</b>']], isPrivate: false });
    expect(api.received.at(-1)).toMatchObject({ path: '/Back%20office/_apis/wit/workitems/$Bug?api-version=7.1', body: [{ op: 'add', path: '/fields/System.Title', value: 'x' }, { op: 'add', path: '/fields/Microsoft.VSTS.TCM.ReproSteps', value: '<p>&lt;b&gt;As it is&lt;/b&gt;</p>' }] });
    api.asksAlso = 'Cost center';
    await expect(systemOf('azure').issues!.look(ask, place)).rejects.toThrow('needs more than a title and a text (Bug asks for Cost center; Task asks for Cost center)');
    expect(api.wrong).toEqual([]);
    for (const status of [203, 302]) {
      Object.assign(api.refuse, { status, answer: '<html>Sign in</html>' });
      await expect(systemOf('azure').who(ask, HOST)).rejects.toThrow('team.example.test answered with a page and not as Azure DevOps\'s API does: it does not take the token (wrong, expired or revoked?)');
    }
    api.close();
  });

  it('Azure DevOps is asked for a description it takes the whole of', async () => {
    const api = await startTeamSystem('azure', git.repository);
    const [ask, place] = at('azure', 'reviews', api);
    await systemOf('azure').reviews!.open(ask, place, { from: 'a-fix', into: 'main', title: 'x', words: [['What it does.'], { points: Array.from({ length: 400 }, (_, i) => [`Place ${i}`]) }, { aside: ['Who opened it.'] }] });
    const { text } = api.reviews[0]!;
    expect(text.length).toBeLessThanOrEqual(4000);
    expect(text).toMatch(/^What it does\.\n\n- Place 0\n[^]*- Place \d+\n\n…\n\n---\n_Who opened it\._$/);
    api.close();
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

  it('is as long as its system takes, the last of it left out first', () => {
    expect(asMarkdown(WORDS, 185)).toBe('- The query holds `req.query.name` as text\n\n**Where** (1 place)\n\n- [`src/a.ts:6`](https://code.example.test/a)\n\n…\n\n---\n_Opened because it was taken on._');
    expect(asMarkdown([['x'.repeat(50)]], 10)).toBe('…');
  });

  it('is HTML, where what somebody wrote is text', () => {
    expect(asHtml(WORDS)).toBe('<ul><li>The query holds <code>req.query.name</code> as text</li></ul><p><strong>Where</strong> (1 place)</p><ul><li><a href="https://code.example.test/a"><code>src/a.ts:6</code></a></li></ul><p><a href="https://app.example.test/o/1">The opportunity</a>.</p><hr><p><em>Opened because it was taken on.</em></p>');
    expect(asHtml([theirs('<img src=x> & "so"')])).toBe('<p>&lt;img src=x&gt; &amp; &quot;so&quot;</p>');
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

it('the systems are named in a sentence', () => {
  expect(SYSTEMS.map((s) => s.id)).toEqual(TEAM_SYSTEMS.map((s) => s.id));
  expect(teamSystems('or', 'issues')).toBe('GitHub, GitLab, Azure DevOps, Jira or Linear');
  expect(teamSystems('and', 'reviews')).toBe('GitHub, GitLab, Bitbucket and Azure DevOps');
});

it('a document that lists them lists them all, or all that track work', () => {
  const root = new URL('../../../../', import.meta.url);
  for (const file of ['README.md', 'SECURITY.md', 'docs/API.md', 'docs/DEPLOYMENT.md', 'docs/PRODUCT-EXPERIENCE.md']) {
    const lists = readFileSync(new URL(file, root), 'utf8').split(/\n\s*\n|\n- /).filter((its) => its.includes('GitHub') && its.includes('Linear'));
    expect(lists, file).not.toEqual([]);
    for (const list of lists) for (const { name, does } of TEAM_SYSTEMS) if (does.includes('issues')) expect(list.replace(/\s+/g, ' '), file).toContain(name);
  }
});

it('a repository is in the system its host was connected as, or its name says', () => {
  const at = (address: string, ...accounts: Array<Pick<Place, 'system' | 'host'>>) => { const its = repositoryAt(address, accounts); return its && `${its.system} ${its.host} ${its.at}`; };
  expect(at('https://github.com/org/app.git')).toBe('github github.com org/app');
  expect(at('git@gitlab.com:org/group/app.git')).toBe('gitlab gitlab.com org/group/app');
  expect(at('https://gitlab.example.com/org/app')).toBe('gitlab gitlab.example.com org/app');
  expect(at('https://code.example.com/org/app')).toBeNull();
  expect(at('https://code.example.com/org/app', { system: 'gitlab', host: 'code.example.com' })).toBe('gitlab code.example.com org/app');
  expect(at('https://ana@bitbucket.org/org/app.git')).toBe('bitbucket bitbucket.org org/app');
  expect(at('https://acme@dev.azure.com/Acme/Back%20office/_git/shop')).toBe('azure dev.azure.com/acme Back office/shop');
  expect(at('https://acme.visualstudio.com/DefaultCollection/Shop/_git/app')).toBe('azure dev.azure.com/acme Shop/app');
  expect(at('https://dev.azure.com/acme/Shop')).toBeNull();
  expect(at('https://github.com/org/group/app')).toBeNull();
  expect(at('/srv/app')).toBeNull();
});
