/**
 * The connection of a program on a person's computer to their server.
 *
 * The server, in priority order:
 * 1. the one named to the program (`--server`)
 * 2. `RECURRSIVE_API_URL`
 * 3. the one `recurrsive login` signed in to
 * 4. `http://localhost:3000`
 *
 * As whom, in priority order:
 * 1. `RECURRSIVE_API_KEY` → `X-API-Key` header
 * 2. `RECURRSIVE_API_TOKEN` → `Authorization: Bearer`
 * 3. what `recurrsive login` kept, sent only to the server it was issued by,
 *    so that pointing a program at another never leaks it, and traded for the
 *    next before it ends: a person signs in once
 *
 * The project: the one named (`RECURRSIVE_PROJECT`), else the one of the
 * repository the program runs in where the server has several.
 */

import { canonicalRepository, VERSION } from '@recurrsive/core';
import { commitsHere, repositoryHere } from '@recurrsive/engine';
import { DEFAULT_SERVER_URL, keepLogin, normalizeServerUrl, readUserConfig, savedLogin } from './kept.js';
import { ApiConnectionError, ApiError, ask, PROJECTS, refusal, REQUEST_TIMEOUT_MS, unanswered, unwrap, type AuthSource, type Connection } from './request.js';

/** A variable of the environment that says something. */
const variable = (name: string): string | undefined => process.env[name]?.trim() || undefined;

/** The server's address (see the order above). */
export const resolveServerUrl = (named?: string): string => normalizeServerUrl(named ?? variable('RECURRSIVE_API_URL') ?? readUserConfig().server ?? DEFAULT_SERVER_URL);

/** The project named for everything the program asks (`--project`, `RECURRSIVE_PROJECT`). */
export const namedProject = (): string | undefined => variable('RECURRSIVE_PROJECT');

/** Whether the program was given credentials of its own, rather than what its person signed in with. */
export const hasOwnKey = (): boolean => (variable('RECURRSIVE_API_KEY') ?? variable('RECURRSIVE_API_TOKEN')) !== undefined;

/** The credentials a request to a server has, and where they are from (see the order above). */
export function resolveAuth(server: string): { headers: Record<string, string>; source: AuthSource } {
  const key = variable('RECURRSIVE_API_KEY');
  if (key) return { headers: { 'X-API-Key': key }, source: 'RECURRSIVE_API_KEY' };
  const token = variable('RECURRSIVE_API_TOKEN');
  if (token) return { headers: { Authorization: `Bearer ${token}` }, source: 'RECURRSIVE_API_TOKEN' };
  const login = savedLogin();
  if (login?.server === normalizeServerUrl(server)) return { headers: { Authorization: `Bearer ${login.token}` }, source: 'login' };
  return { headers: {}, source: 'none' };
}

/** What a program is called on the server: its sessions and its audit trail say which one asked. */
const agent = (program: string): Record<string, string> => ({ 'User-Agent': `${program}/${VERSION}` });

/** How a program asks: its name, and what a question may say for itself. */
export interface Asker {
  /** `recurrsive-cli`, `recurrsive-mcp`. */
  program: string;
  /** Another server than the one this computer asks. */
  server?: string;
  /** A token to ask with instead of what this computer has; null for a question that needs none. */
  token?: string | null;
  /** How long to wait for the whole answer (default {@link REQUEST_TIMEOUT_MS}). */
  timeoutMs?: number;
  /** Told once which project was meant, when nobody named one. */
  onProject?: (project: { slug: string; name: string }) => void;
}

/** How long before its end a token is traded: a long answer still arrives within it. */
const TRADED_BEFORE_MS = 2 * 60_000;

let trading: Promise<void> | null = null;

/** Trades what was kept for the next. One that the server takes no more stays: the refusal of what is asked with it says to sign in again. */
async function trade(program: string): Promise<void> {
  const login = savedLogin();
  if (!login?.refresh || !login.clientId || (login.until ?? 0) - Date.now() > TRADED_BEFORE_MS) return;
  try {
    const next = await plainRequest<{ access_token: string; refresh_token: string; expires_in: number }>(program, `${login.server}/oauth/token`, new URLSearchParams({ grant_type: 'refresh_token', refresh_token: login.refresh, client_id: login.clientId }));
    keepLogin({ ...login, token: next.access_token, refresh: next.refresh_token, until: Date.now() + next.expires_in * 1000 });
  } catch (err) {
    if (!(err instanceof ApiError)) throw err;
  }
}

/** The headers a request to a server has: the sign-in, when it is what there is, renewed before it ends. Several questions at once trade it once. */
async function credentials(program: string, server: string): Promise<Record<string, string>> {
  if (resolveAuth(server).source === 'login') await (trading ??= trade(program).finally(() => { trading = null; }));
  return resolveAuth(server).headers;
}

/** Which project was meant, by where the program runs and which server it asks: one that runs long asks again after a while. */
const meant = new Map<string, { slug: string; until: number }>();
const MEANT_FOR_MS = 5 * 60_000;
const placeOf = (address: string): string => `${process.cwd()}\n${address}`;

const meantFor = (address: string): string | undefined => {
  const known = meant.get(placeOf(address));
  return known && known.until > Date.now() ? known.slug : undefined;
};

/** A connection from this computer to a server. */
export function connectionFrom(asker: Asker): Connection {
  const { program, server, token, timeoutMs = REQUEST_TIMEOUT_MS } = asker;
  const address = resolveServerUrl(server);
  const project = namedProject() ?? meantFor(address);
  return {
    address,
    ...(project ? { project } : {}),
    as: token === undefined ? resolveAuth(address).source : 'none',
    async send({ method, path, headers, body }) {
      const own = token === undefined ? await credentials(program, address) : token === null ? {} : { Authorization: `Bearer ${token}` };
      try {
        const res = await fetch(`${address}${path}`, { method, headers: { ...agent(program), ...own, ...headers }, signal: AbortSignal.timeout(timeoutMs), ...(body === undefined ? {} : { body }) });
        // The wait covers the body too: a server that sends headers and then stalls is not an answer
        return { status: res.status, statusText: res.statusText, text: res.status === 204 ? '' : await res.text() };
      } catch (err) {
        throw unanswered(address, err, timeoutMs);
      }
    },
    here: () => projectHere(asker),
  };
}

/** What a project says of its repository. */
interface Known { slug: string; name: string; repository: string; branch?: string | null; commit?: string | null }

/**
 * The projects whose repository is the one here: by an address it knows, its
 * `origin` before another (a fork's `upstream`); else, since a clone goes on
 * naming the address it was made from when the repository is renamed or moves,
 * by having the commit a project was last analyzed at.
 */
async function ofThisRepository(root: string, here: { addresses: string[] }, projects: readonly Known[]): Promise<Known[]> {
  for (const address of here.addresses.map(canonicalRepository)) {
    const its = address === null ? [] : projects.filter((p) => canonicalRepository(p.repository) === address);
    if (its.length > 0) return its;
  }
  const has = await commitsHere(root, projects.flatMap((p) => p.commit ?? []));
  const its = projects.filter((p) => p.commit && has.has(p.commit));
  // Copies of one repository can be projects of their own: which one is meant is the person's to say
  return new Set(its.map((p) => canonicalRepository(p.repository) ?? p.repository)).size === 1 ? its : [];
}

/**
 * The project of the repository a program runs in: what is meant when several
 * are there and nobody names one. Its branch decides between projects of one
 * repository. Undefined when it is none of them.
 */
export async function projectHere(asker: Asker): Promise<string | undefined> {
  const { address } = connectionFrom(asker);
  const known = meantFor(address);
  if (known) return known;
  const root = process.cwd();
  const here = await repositoryHere(root);
  if (!here) return undefined;
  // Which there are is asked for its own sake: what goes wrong here is not what was asked
  const all = await ask(connectionFrom(asker), PROJECTS).then(unwrap<Known[]>).catch(() => []);
  const its = await ofThisRepository(root, here, all);
  const project = its.find((p) => p.branch && p.branch === here.branch) ?? its.find((p) => !p.branch) ?? its[0];
  if (!project) return undefined;
  meant.set(placeOf(address), { slug: project.slug, until: Date.now() + MEANT_FOR_MS });
  asker.onProject?.(project);
  return project.slug;
}

/** A request with no credentials to an address the server gave, and its answer as it is. Fields are sent as a form, anything else as JSON. */
export async function plainRequest<T>(program: string, address: string, body?: URLSearchParams | object): Promise<T> {
  const { origin } = new URL(address);
  const its = connectionFrom({ program, server: origin, token: null });
  const { project: _project, here: _here, ...bare } = its;
  return await ask(bare, address.slice(origin.length), body === undefined ? {} : { method: 'POST', body }) as T;
}

/**
 * Asks for an answer that is told as it is made, as events of a stream, and
 * hands each on. It takes as long as it takes, but a server that says
 * nothing for as long as a request may wait (it marks the time while it
 * works) is taken to be gone.
 */
export async function streamFrom<T>({ program, server }: Asker, path: string, body: object, onEvent: (event: T) => void): Promise<void> {
  const address = resolveServerUrl(server);
  const own = await credentials(program, address);
  const url = `${address}${path}`;
  const silent = new AbortController();
  const heard = (): NodeJS.Timeout => setTimeout(() => silent.abort(new DOMException('No answer in time', 'TimeoutError')), REQUEST_TIMEOUT_MS);
  let quiet = heard();
  try {
    const res = await fetch(url, { method: 'POST', headers: { ...agent(program), ...own, Accept: 'text/event-stream', 'Content-Type': 'application/json' }, signal: silent.signal, body: JSON.stringify(body) });
    if (!res.ok || !res.body) throw refusal({ status: res.status, statusText: res.statusText, text: await res.text() }, 'POST', url);
    let left = '';
    for await (const piece of res.body.pipeThrough(new TextDecoderStream())) {
      clearTimeout(quiet);
      quiet = heard();
      const lines = `${left}${piece}`.split('\n');
      left = lines.pop() ?? '';
      for (const line of lines) if (line.startsWith('data: ')) onEvent(JSON.parse(line.slice('data: '.length)));
    }
  } catch (err) {
    throw err instanceof ApiError || err instanceof ApiConnectionError ? err : unanswered(address, err);
  } finally {
    clearTimeout(quiet);
  }
}
