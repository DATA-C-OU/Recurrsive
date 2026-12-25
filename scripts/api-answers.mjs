#!/usr/bin/env node
/**
 * What a running server answers, held to the document it publishes.
 *
 *   ANSWERS_USER=… ANSWERS_PASSWORD=… node scripts/api-answers.mjs --server https://api.example.com
 *
 * Every operation that only reads is asked of every project the account may
 * see, and each answer is held to what the server's own OpenAPI document says
 * of it: a status or a field that is not described, one that is missing, one
 * of another kind. The tests hold what this version writes; this holds what
 * is kept on a real server, by this version and those before it. Run it after
 * a release.
 *
 * What to ask is read from the document: a part of an address (`{id}`) is
 * filled in from the first entry of the list the address goes on from, and a
 * parameter that must be given with the first of its values. An operation it
 * finds nothing to ask with is named, not passed over in silence; a file (a
 * report, an export) is not fetched.
 *
 * It changes nothing: it only reads, then signs out. It prints the names of
 * fields and never what is in them, so it can be run where the data is not
 * the reader's to show. Credentials are read from the environment and never
 * printed.
 *
 * Exit code: 0 when every answer is as described, 1 when one is not, 2 when
 * the server could not be asked. Needs a build (`pnpm build`).
 */

import { schemaMismatches } from '../packages/core/dist/index.js';

const args = process.argv.slice(2);
const SERVER = (args[args.indexOf('--server') + 1] ?? '').replace(/\/$/, '');
const { ANSWERS_USER: username, ANSWERS_PASSWORD: password } = process.env;
if (!args.includes('--server') || !username || !password) {
  console.error('Usage: ANSWERS_USER=… ANSWERS_PASSWORD=… node scripts/api-answers.mjs --server <url>');
  process.exit(2);
}

let token;
/** One request, asked again when the server says to wait. */
async function ask(path, init = {}) {
  for (;;) {
    const response = await fetch(`${SERVER}${path}`, { ...init, headers: { ...(token ? { authorization: `Bearer ${token}` } : {}), ...init.headers }, signal: AbortSignal.timeout(120_000) });
    if (response.status !== 429) return response;
    await response.body?.cancel();
    await new Promise((done) => { setTimeout(done, 1000 * Number(response.headers.get('retry-after') ?? 5)); });
  }
}
const post = (path, body) => ask(path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });

/** The value a parameter that must be given is asked with. */
const valueFor = ({ schema = {} }) => String(schema.default ?? schema.enum?.[0] ?? (schema.type === 'string' ? 'a' : schema.minimum ?? 1));

/** What was asked, and what came of it. */
const asked = { answers: 0, statuses: {}, wrong: new Map(), unasked: new Set() };

/** The entries a list answers, whatever it calls them beside `data`. */
const entriesOf = (body) => [body?.data, ...Object.values(body?.data ?? {})].find((v) => Array.isArray(v) && v.length > 0) ?? [];

/** Hold every reading operation to the document, for one project or for none. */
async function hold(document, project) {
  const reads = Object.entries(document.paths).flatMap(([path, methods]) => (methods.get ? [[path, methods.get]] : []));
  const about = (operation) => /PROJECT_REQUIRED/.test(operation.responses['400']?.description ?? '');
  const answered = new Map();
  // An address that goes on from another is asked after it, with what that one listed
  for (const [path, operation] of reads.sort(([a], [b]) => a.length - b.length)) {
    if (about(operation) !== Boolean(project)) continue;
    const succeeds = Object.entries(operation.responses).find(([status]) => /^2/.test(status))?.[1];
    if (!Object.values(succeeds?.content ?? {}).some((kind) => kind.schema)) continue; // a file, or nothing in it
    let address = path;
    for (const [whole, name] of path.matchAll(/\{(\w+)\}/g)) {
      const from = answered.get(path.slice(0, path.indexOf(whole) - 1));
      const first = from?.[0];
      const value = first && (first[name] ?? first.id ?? first.slug ?? first.provider);
      if (value !== undefined) address = address.replace(whole, encodeURIComponent(value));
    }
    if (address.includes('{')) { asked.unasked.add(path); continue; }
    const query = new URLSearchParams((operation.parameters ?? []).filter((p) => p.in === 'query' && p.required).map((p) => [p.name, valueFor(p)]));
    if (project) query.set('project', project.id);
    const response = await ask(`${address}${query.size > 0 ? `?${query}` : ''}`);
    const { status } = response;
    const text = await response.text();
    asked.answers++;
    asked.statuses[status] = (asked.statuses[status] ?? 0) + 1;
    const said = operation.responses[status] ?? (status >= 400 ? operation.responses.default : undefined);
    const problems = [];
    if (!said) problems.push('this status is not described');
    else {
      const kind = (response.headers.get('content-type') ?? '').split(';')[0];
      const of = said.content?.[kind];
      if (!of && text) problems.push(`it is ${kind || 'of no kind'}, which is not described`);
      if (of?.schema) {
        const body = JSON.parse(text);
        problems.push(...schemaMismatches(body, of.schema, document.components.schemas));
        if (status < 300) answered.set(path, entriesOf(body));
      }
    }
    const key = `GET ${path} ${status}`;
    for (const problem of problems) asked.wrong.set(key, (asked.wrong.get(key) ?? new Set()).add(problem));
  }
}

try {
  const document = await (await ask('/api/v1/openapi.json')).json();
  if (!document.components?.schemas) throw new Error('the document of this server does not say what is answered: it is older than this check');
  const signedIn = await post('/api/v1/auth/login', { username, password });
  if (!signedIn.ok) throw new Error(`the sign-in was refused with ${signedIn.status}`);
  token = (await signedIn.json()).data.token;
  try {
    const projects = (await (await ask('/api/v1/projects')).json()).data;
    await hold(document, undefined);
    for (const project of projects) await hold(document, project);
    console.log(`${asked.answers} answers read over ${projects.length} projects, by status: ${Object.entries(asked.statuses).map(([s, n]) => `${s} × ${n}`).join(', ')}`);
  } finally {
    await post('/api/v1/auth/logout', {});
  }
} catch (error) {
  console.error(`${SERVER} could not be asked: ${error instanceof Error ? error.message : String(error)}`);
  process.exit(2);
}
if (asked.unasked.size > 0) console.log(`Not asked, with nothing listed to ask with: ${[...asked.unasked].join(', ')}`);
if (asked.wrong.size === 0) console.log('Every answer is as the server describes it.');
for (const [operation, problems] of asked.wrong) console.log(`${operation}:\n  ${[...problems].join('\n  ')}`);
process.exit(asked.wrong.size > 0 ? 1 : 0);
