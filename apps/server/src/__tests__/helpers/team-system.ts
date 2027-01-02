/**
 * The systems a team works in, as the product asks them, for tests: the
 * network boundary, the only thing replaced. Each keeps what it is given,
 * and holds every request and every answer of its own to what the system's
 * maker publishes of its API (descriptions/, written by
 * scripts/described.mjs): `wrong` is what the real one would not take, or
 * would not say. A branch put up for review has to be in the repository a
 * test's git server serves.
 */

import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { buildSchema, graphql } from 'graphql';
import type { SystemId } from '../../connections/system.js';

export interface Received { method: string; path: string; body: Record<string, unknown> | null; authorization: string | undefined }

/** An issue as a system keeps it. */
export interface Tracked { id: string; label: string; title: string; text: string; state: string; isPrivate: boolean; said: string[] }

export interface TeamSystem {
  /** Where its API is. */
  url: string;
  received: Received[];
  issues: Map<string, Tracked>;
  reviews: Array<{ label: string; from: string; into: string; title: string; text: string }>;
  /** What every request, or those whose `METHOD /path` matches, is refused with. */
  refuse: { status: number | null; answer?: unknown; of?: RegExp };
  /** What anyone can read, by what the system calls it. */
  publicPlaces: Set<string>;
  /** What is asked for besides a summary and a description, where somebody made it so (Jira, Azure DevOps). */
  asksAlso: string | null;
  wrong: string[];
  close: () => void;
}

// ── Held to what its maker says of it ────────────────────────────────────

interface Shape { type?: string | string[]; enum?: unknown[]; required?: string[]; properties?: Record<string, Shape>; items?: Shape }
interface Call { query: string[]; given?: Record<string, string>; takes?: string[]; body?: Shape; answers: number[]; answer: Shape }

/** What is asked though its maker describes it nowhere, and why that is no risk. */
const UNDESCRIBED = ['GET /_apis/connectionData']; // Azure DevOps: only whose the token is, named "its owner" without it

const described = (file: string): string => readFileSync(new URL(`../descriptions/${file}`, import.meta.url), 'utf8');

const kindOf = (value: unknown): string => (Array.isArray(value) ? 'array' : value === null ? 'null' : Number.isInteger(value) ? 'integer' : typeof value);

/** What of a value is not as it is described, by where it is. */
function unlike(value: unknown, shape: Shape, at: string): string[] {
  const kinds = [shape.type ?? []].flat();
  const kind = kindOf(value);
  if (kinds.length > 0 && !kinds.includes(kind) && !(kind === 'integer' && (kinds.includes('number') || kinds.includes('string')))) return [`${at} is ${kind}, and not ${kinds.join(' or ')}`];
  if (shape.enum && !shape.enum.includes(value)) return [`${at} is ${JSON.stringify(value)}, and not one of ${shape.enum.join(', ')}`];
  if (Array.isArray(value)) return value.flatMap((one, i) => (shape.items ? unlike(one, shape.items, `${at}[${i}]`) : []));
  if (value === null || typeof value !== 'object') return [];
  const missing = (shape.required ?? []).filter((name) => !Object.hasOwn(value, name)).map((name) => `${at} has no ${name}`);
  return [...missing, ...Object.entries(value).flatMap(([name, its]) => (!shape.properties ? [] : shape.properties[name] ? unlike(its, shape.properties[name], `${at}.${name}`) : [`${at}.${name} is not described`]))];
}

/** The call of a description that an address is; the one with the most words of its own where two fit. */
function callOf(calls: Record<string, Call>, method: string, path: string): [string, Call] | undefined {
  return Object.entries(calls)
    .filter(([name]) => { const [its, template = ''] = name.split(' '); return its === method && new RegExp(`^${template.replace(/\$/g, '\\$').replace(/(\\\$)?\{[^}]+\}/g, '$1[^/]+')}$`).test(path); })
    .sort(([a], [b]) => a.split('{').length - b.split('{').length)[0];
}

/** What of a request its maker's description does not say: what is asked for in its address, and what it is sent, and as what. */
function notAsked(name: string, { query, given = {}, takes, body: shape }: Call, asked: URLSearchParams, body: Record<string, unknown> | null, sentAs: string): string[] {
  const wrong = [...asked.keys()].filter((q) => !query.includes(q)).map((q) => `${name} takes no ?${q}`);
  for (const [q, value] of Object.entries(given)) if (asked.get(q) !== value) wrong.push(`${name} is asked with ?${q}=${value}`);
  if (!body) return wrong;
  if (!shape) return [...wrong, `${name} takes no body`];
  if (takes && !takes.includes(sentAs)) wrong.push(`${name} takes ${takes.join(' or ')}, and not ${sentAs}`);
  return [...wrong, ...unlike(body, shape, name)];
}

// ── What each does ───────────────────────────────────────────────────────

type Answer = [status: number, answer?: unknown];
type Does = (asked: { method: string; path: string; query: URLSearchParams; body: Record<string, unknown>; signed: boolean }) => Answer;
type Its = Omit<TeamSystem, 'url' | 'close'>;

const SITE = 'https://tracker.example.test';
const text = (value: unknown): string => (typeof value === 'string' ? value : JSON.stringify(value));

/** The next issue of a system. */
function keep(its: Its, label: (nth: number) => string, { title, text: words, isPrivate = false, state }: { title: unknown; text: unknown; isPrivate?: boolean; state: string }, idOf = (nth: number) => String(nth)): Tracked {
  const nth = its.issues.size + its.reviews.length + 1;
  const issue: Tracked = { id: idOf(nth), label: label(nth), title: String(title), text: text(words), state, isPrivate, said: [] };
  its.issues.set(issue.id, issue);
  return issue;
}

/** Puts a branch up for review, where the repository has it. */
function review(its: Its, repository: string | undefined, sign: string, { from, into, title, text: words }: { from: unknown; into: unknown; title: unknown; text: unknown }): { label: string; nth: number } | null {
  try {
    for (const branch of [from, into]) execFileSync('git', ['-C', repository ?? '', 'rev-parse', '--verify', '--quiet', `refs/heads/${String(branch)}`], { stdio: 'pipe' });
  } catch {
    return null;
  }
  const nth = its.issues.size + its.reviews.length + 1;
  its.reviews.push({ label: `${sign}${nth}`, from: String(from), into: String(into), title: String(title), text: text(words) });
  return { label: `${sign}${nth}`, nth };
}

const DOES: Record<Exclude<SystemId, 'linear'>, (its: Its, repository: string | undefined) => Does> = {
  github: (its, repository) => ({ method, path, body }) => {
    if (path === '/user') return [200, { login: 'octo', id: 7, email: null }];
    const [, place = '', what = ''] = /^\/repos\/([^/]+\/[^/]+)(.*)$/.exec(path) ?? [];
    const isPublic = its.publicPlaces.has(place);
    const asked = `${method} ${what}`;
    if (asked === 'GET ') return [200, { full_name: place, private: !isPublic, visibility: isPublic ? 'public' : 'private', default_branch: 'main' }];
    if (asked === 'GET /issues' || asked === 'GET /pulls') return [200, []];
    if (asked === 'POST /issues') { const { id } = keep(its, (n) => `#${n}`, { title: body['title'], text: body['body'], state: 'open' }); return [201, { number: Number(id), html_url: `${SITE}/${place}/issues/${id}` }]; }
    if (asked === 'POST /pulls') {
      const opened = review(its, repository, '#', { from: body['head'], into: body['base'], title: body['title'], text: body['body'] });
      return opened ? [201, { number: opened.nth, html_url: `${SITE}/${place}/pull/${opened.nth}` }] : [422, { message: 'Validation Failed', errors: [{ message: 'head is invalid' }] }];
    }
    const issue = its.issues.get(/^\/issues\/(\d+)/.exec(what)?.[1] ?? '');
    if (!issue) return [404, { message: 'Not Found' }];
    if (what.endsWith('/comments')) { issue.said.push(text(body['body'])); return [201, { id: 1 }]; }
    issue.state = body['state'] === 'closed' ? `closed as ${String(body['state_reason'])}` : 'open';
    return [200, { number: Number(issue.id) }];
  },
  gitlab: (its, repository) => ({ method, path, body }) => {
    if (path === '/user') return [200, { id: 7, username: 'tanuki', commit_email: 'tanuki@example.test' }];
    const [, at = '', what = ''] = /^\/projects\/([^/]+)(.*)$/.exec(path) ?? [];
    const place = decodeURIComponent(at);
    const asked = `${method} ${what}`;
    if (asked === 'GET ') return [200, { path_with_namespace: place, visibility: its.publicPlaces.has(place) ? 'public' : 'private', default_branch: 'main' }];
    if (asked === 'GET /issues' || asked === 'GET /merge_requests') return [200, []];
    if (asked === 'POST /issues') { const { id } = keep(its, (n) => `#${n}`, { title: body['title'], text: body['description'], isPrivate: body['confidential'] === true, state: 'open' }); return [201, { iid: Number(id), web_url: `${SITE}/${place}/-/issues/${id}` }]; }
    if (asked === 'POST /merge_requests') {
      const opened = review(its, repository, '!', { from: body['source_branch'], into: body['target_branch'], title: body['title'], text: body['description'] });
      return opened ? [201, { iid: opened.nth, web_url: `${SITE}/${place}/-/merge_requests/${opened.nth}` }] : [400, { message: { source_branch: ['does not exist'] } }];
    }
    const issue = its.issues.get(/^\/issues\/(\d+)/.exec(what)?.[1] ?? '');
    if (!issue) return [404, { message: '404 Not found' }];
    if (what.endsWith('/notes')) { issue.said.push(text(body['body'])); return [201, { id: 1 }]; }
    issue.state = body['state_event'] === 'close' ? 'closed' : 'open';
    return [200, { iid: Number(issue.id) }];
  },
  jira: (its) => ({ method, path, body, signed }) => {
    if (path === '/myself') return [200, { displayName: 'Ana of the team' }];
    if (path === '/project/search') return [200, { values: [{ key: 'SHOP', name: 'Shop' }, { key: 'OPS', name: 'Operations' }], total: 2 }];
    const project = /^\/project\/([^/]+)$/.exec(path)?.[1];
    if (project) return signed || its.publicPlaces.has(project) ? [200, { key: project }] : [404, { errorMessages: ['No project could be found'], errors: {} }];
    if (/\/issuetypes$/.test(path)) return [200, { issueTypes: [{ id: '5', name: 'Sub-task', subtask: true, hierarchyLevel: -1 }, { id: '1', name: 'Epic', subtask: false, hierarchyLevel: 1 }, { id: '2', name: 'Bug', subtask: false, hierarchyLevel: 0 }, { id: '3', name: 'Task', subtask: false, hierarchyLevel: 0 }] }];
    if (/\/issuetypes\/\d+$/.test(path)) return [200, { fields: [{ fieldId: 'summary', name: 'Summary', required: true, hasDefaultValue: false }, { fieldId: 'reporter', name: 'Reporter', required: true, hasDefaultValue: false }, { fieldId: 'priority', name: 'Priority', required: true, hasDefaultValue: true }, ...(its.asksAlso ? [{ fieldId: 'customfield_1', name: its.asksAlso, required: true, hasDefaultValue: false }] : [])] }];
    if (method === 'POST' && path === '/issue') {
      const fields = body['fields'] as { summary: string; description: unknown; issuetype: { id: string } };
      const { id } = keep(its, (n) => `SHOP-${n}`, { title: fields.summary, text: fields.description, state: 'To Do' }, (n) => `SHOP-${n}`);
      return [201, { id: '10000', key: id }];
    }
    const issue = its.issues.get(/^\/issue\/([^/]+)/.exec(path)?.[1] ?? '');
    if (!issue) return [404, { errorMessages: ['Issue does not exist or you do not have permission to see it.'], errors: {} }];
    if (path.endsWith('/comment')) { issue.said.push(text(body['body'])); return [201, { id: '1' }]; }
    const ways = [['11', 'To Do', 'new'], ['21', 'In Progress', 'indeterminate'], ['31', "Won't do", 'done'], ['41', 'Done', 'done']] as const;
    const status = (name: string) => ({ name, statusCategory: { key: ways.find((w) => w[1] === name)![2] } });
    if (path.endsWith('/transitions') && method === 'GET') {
      return [200, { transitions: ways.filter((w) => w[1] !== issue.state).map(([id, name, kind]) => ({ id, name, to: status(name), fields: kind === 'done' ? { resolution: { required: true, name: 'Resolution', allowedValues: [{ id: '1', name: 'Done' }, { id: '2', name: "Won't Do" }] } } : {} })) }];
    }
    if (path.endsWith('/transitions')) {
      const { transition, fields } = body as { transition: { id: string }; fields?: { resolution?: { id: string } } };
      const way = ways.find((w) => w[0] === transition.id)!;
      if (way[2] === 'done' && !fields?.resolution) return [400, { errorMessages: [], errors: { resolution: 'Resolution is required.' } }];
      issue.state = way[1];
      return [204];
    }
    return [200, { fields: { status: status(issue.state) } }];
  },
  bitbucket: (its, repository) => ({ method, path, body }) => {
    if (path === '/user') return [200, { display_name: 'Ana of the team' }];
    const [, place = '', what = ''] = /^\/repositories\/([^/]+\/[^/]+)(.*)$/.exec(path) ?? [];
    if (!what) return [200, { full_name: place, is_private: !its.publicPlaces.has(place), mainbranch: { name: 'main' } }];
    if (method === 'GET') return [200, { values: [], size: 0 }];
    const { source, destination } = body as { source: { branch: { name: string } }; destination: { branch: { name: string } } };
    const opened = review(its, repository, '#', { from: source.branch.name, into: destination.branch.name, title: body['title'], text: body['description'] });
    return opened ? [201, { id: opened.nth, links: { html: { href: `${SITE}/${place}/pull-requests/${opened.nth}` } } }] : [400, { type: 'error', error: { message: 'source: branch not found' } }];
  },
  azure: (its, repository) => ({ method, path, body }) => {
    if (path === '/_apis/connectionData') return [200, { authenticatedUser: { providerDisplayName: 'Ana of the team', properties: { Account: { $type: 'System.String', $value: 'ana@example.test' } } } }];
    const projects = ['Shop', 'Back office'].map((name) => ({ id: name, name, visibility: its.publicPlaces.has(name) ? 'public' : 'private' }));
    const listed = (value: unknown[]): Answer => [200, { count: value.length, value }];
    if (path === '/_apis/projects') return listed(projects);
    const [, project = '', what = ''] = /^(?:\/_apis\/projects)?\/([^/]+)(.*)$/.exec(path) ?? [];
    const its_ = projects.find((p) => p.name === decodeURIComponent(project));
    if (!its_) return [404, { message: 'TF200016: The following project does not exist.' }];
    if (!what) return [200, its_];
    if (what === '/_apis/wit/workitemtypes') {
      const fields = (own: string) => [
        { referenceName: 'System.Title', name: 'Title', alwaysRequired: true }, { referenceName: 'System.AreaId', name: 'Area ID', alwaysRequired: true }, { referenceName: 'Microsoft.VSTS.Common.Priority', name: 'Priority', alwaysRequired: true, defaultValue: '2' },
        { referenceName: own, name: 'What it is about', alwaysRequired: false }, { referenceName: 'System.Description', name: 'Description', alwaysRequired: false }, ...(its.asksAlso ? [{ referenceName: 'Custom.Also', name: its.asksAlso, alwaysRequired: true }] : []),
      ];
      return listed([{ name: 'Epic', isDisabled: false, fields: fields('System.Description') }, { name: 'Task', isDisabled: false, fields: fields('System.Description') }, { name: 'Bug', isDisabled: false, fields: fields('Microsoft.VSTS.TCM.ReproSteps') }]);
    }
    if (what.endsWith('/states')) return listed(AZURE_STATES);
    if (method === 'POST' && what.includes('/workitems/$')) {
      const given = new Map((body as unknown as Array<{ path: string; value: unknown }>).map((one) => [one.path, one.value]));
      const { id } = keep(its, (n) => `#${n}`, { title: given.get('/fields/System.Title'), text: given.get('/fields/Microsoft.VSTS.TCM.ReproSteps'), state: 'New' });
      return [200, { id: Number(id) }];
    }
    if (what.includes('/wit/')) {
      const issue = its.issues.get(/\/workitems\/(\d+)/i.exec(what)?.[1] ?? '');
      if (!issue) return [404, { message: 'TF401232: Work item does not exist, or you do not have permissions to read it.' }];
      if (what.endsWith('/comments')) { issue.said.push(text(body['text'])); return [200, { id: 1 }]; }
      if (method === 'PATCH') issue.state = String((body as unknown as Array<{ value: unknown }>)[0]!.value);
      return [200, { id: Number(issue.id), fields: { 'System.State': issue.state, 'System.WorkItemType': 'Bug' } }];
    }
    if (!what.endsWith('/pullrequests')) return [200, { name: decodeURIComponent(what.split('/').pop() ?? ''), defaultBranch: 'refs/heads/main' }];
    if (method === 'GET') return listed([]);
    const branch = (ref: unknown): string => String(ref).replace(/^refs\/heads\//, '');
    const opened = review(its, repository, '!', { from: branch(body['sourceRefName']), into: branch(body['targetRefName']), title: body['title'], text: body['description'] });
    return opened ? [200, { pullRequestId: opened.nth }] : [400, { message: 'TF401398: The pull request cannot be activated because the source and/or the target branch no longer exists.' }];
  },
};

/** Bitbucket and Azure DevOps, where code is reviewed beside what tracks the work. */
const AZURE_STATES = [['New', 'Proposed'], ['Active', 'InProgress'], ['Resolved', 'Resolved'], ['Closed', 'Completed']].map(([name, category]) => ({ name, category }));

/** Linear answers what is asked of it in GraphQL, by its own schema. */
function linear(its: Its): (body: Record<string, unknown>) => Promise<Answer> {
  const schema = buildSchema(described('linear.graphql'));
  const states = [['s-backlog', 'backlog', 0], ['s-todo', 'unstarted', 1], ['s-done', 'completed', 3], ['s-canceled', 'canceled', 4]] as const;
  const asNode = (issue: Tracked) => ({ id: issue.id, identifier: issue.label, url: `${SITE}/issue/${issue.label}`, state: { id: issue.state, type: states.find((s) => s[0] === issue.state)![1], position: 0 }, team: { states: { nodes: states.map(([id, type, position]) => ({ id, type, position })) } } });
  const found = (id: string): Tracked => { const issue = its.issues.get(id); if (!issue) throw new Error('Entity not found: Issue'); return issue; };
  const rootValue = {
    viewer: { name: 'Lin', email: 'lin@example.test' },
    teams: { nodes: [{ id: 'team-1', key: 'SHO', name: 'Shop' }] },
    team: ({ id }: { id: string }) => { if (id !== 'team-1') throw new Error('Entity not found: Team'); return { id }; },
    issue: ({ id }: { id: string }) => asNode(found(id)),
    issueCreate: ({ input }: { input: { title: string; description: string } }) => ({ success: true, issue: asNode(keep(its, (n) => `SHO-${n}`, { title: input.title, text: input.description, state: 's-backlog' }, (n) => `issue-${n}`)) }),
    commentCreate: ({ input }: { input: { issueId: string; body: string } }) => { found(input.issueId).said.push(input.body); return { success: true }; },
    issueUpdate: ({ id, input }: { id: string; input: { stateId: string } }) => { found(id).state = input.stateId; return { success: true }; },
  };
  return async ({ query, variables }) => {
    const answer = await graphql({ schema, source: String(query), rootValue, variableValues: variables as Record<string, unknown> });
    for (const err of answer.errors ?? []) if (!err.message.startsWith('Entity not found')) its.wrong.push(err.message);
    return [200, answer];
  };
}

export async function startTeamSystem(system: SystemId, repository?: string): Promise<TeamSystem> {
  const its: Its = { received: [], issues: new Map(), reviews: [], refuse: { status: null }, publicPlaces: new Set(), asksAlso: null, wrong: [] };
  const calls = system === 'linear' ? {} : (JSON.parse(described(`${system}.json`)) as { calls: Record<string, Call> }).calls;
  const does = system === 'linear' ? null : DOES[system](its, repository);
  const asks = linear(its);
  const server = createServer((req, res) => {
    let raw = '';
    req.on('data', (c: Buffer) => { raw += c.toString(); });
    req.on('end', () => void (async () => {
      const method = req.method ?? 'GET';
      const url = new URL(req.url ?? '/', 'http://x');
      const body = raw ? (JSON.parse(raw) as Record<string, unknown>) : null;
      const authorization = req.headers.authorization ?? (req.headers['private-token'] as string | undefined);
      its.received.push({ method, path: `${url.pathname}${url.search}`, body, authorization });
      const give = ([status, answer]: Answer): void => { res.writeHead(status, { 'content-type': 'application/json' }).end(answer === undefined ? '' : typeof answer === 'string' ? answer : JSON.stringify(answer)); };
      const { status, of, answer: said } = its.refuse;
      if (status && (of?.test(`${method} ${url.pathname}`) ?? true)) return give([status, said ?? { message: 'Resource not accessible by personal access token' }]);
      if (!does) return give(await asks(body ?? {}));
      const [name, call] = callOf(calls, method, url.pathname) ?? [];
      if (call) its.wrong.push(...notAsked(name!, call, url.searchParams, body, req.headers['content-type'] ?? ''));
      else if (!UNDESCRIBED.includes(`${method} ${url.pathname}`)) its.wrong.push(`${method} ${url.pathname} is not described`);
      const answered = does({ method, path: url.pathname, query: url.searchParams, body: body ?? {}, signed: authorization !== undefined });
      if (call && answered[0] < 300) its.wrong.push(...(call.answers.includes(answered[0]) ? [] : [`${name} never answers ${answered[0]}`]), ...(answered[1] === undefined ? [] : unlike(answered[1], call.answer, `the answer of ${name}`)));
      give(answered);
    })());
  });
  await new Promise<void>((resolve) => { server.listen(0, '127.0.0.1', resolve); });
  return Object.assign(its, { url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, close: () => { server.close(); } });
}
