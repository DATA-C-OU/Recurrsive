/**
 * What the product does in a repository on GitHub (or GitHub Enterprise) on a
 * team's behalf goes through here: the token of each host, the repository a
 * project's address names, and one call at a time to the host's REST API.
 * What is done with it is elsewhere: opportunities worked as issues
 * (issues.ts), a proven fix opened as a pull request (pull-requests.ts).
 *
 * A token (one per host, stored encrypted, never returned or logged) acts for
 * whoever made it, and can do what that person let it: each use says what it
 * needs, and a refusal names it. Calls go through the outbound guard (public
 * addresses only, no redirects followed).
 */

import { PRODUCT, hostedRepository, inTextOrder, nowISO } from '#core';
import { normalizeHost } from '../git-credentials.js';
import { HttpError } from '../http-error.js';
import type { ProjectRecord } from '../project-records.js';
import { decryptSecret, encryptSecret } from '../secret-box.js';
import { safeFetch } from '../security/outbound.js';
import { store } from '../store.js';

const TOKENS = 'issue_tokens';

/** A repository on a GitHub host. */
export interface GitHubRepository {
  host: string;
  owner: string;
  name: string;
  /** Where its pages are: `https://host` (the scheme it is cloned over). */
  web: string;
}

interface StoredToken {
  host: string;
  token: string; // encrypted
  /** The host's REST API, when not where its kind keeps it (an Enterprise install served at another path). */
  apiUrl?: string;
  createdAt: string;
  createdBy: string;
}

/** A host with a token, as it is listed: whose it is and since when, never the token. */
export interface GitHubHost {
  host: string;
  api_url: string;
  created_at: string;
  created_by: string;
}

/** Why GitHub could not be asked, or did not do it, for the reply's `code`. */
export type GitHubRefusal = 'NOT_A_GITHUB_REPOSITORY' | 'NO_TOKEN' | 'TOKEN_UNREADABLE' | 'GITHUB_REFUSED' | 'GITHUB_UNREACHABLE';

/**
 * A refusal with what to do about it, said to the person who asked. What the
 * host refused, or a host that cannot be reached, is a 422 like a clone that
 * fails: never a 502 or 504, which the proxies in front of a server treat as
 * their own and answer with their own page. `answered` is what the host
 * answered with, where it did.
 */
export class GitHubError extends HttpError {
  constructor(statusCode: 400 | 409 | 422, message: string, code: GitHubRefusal, readonly answered?: number) {
    super(statusCode, message, code);
    this.name = 'GitHubError';
  }
}

/** What a token has to be allowed, by what is done with it. */
const NEEDS = {
  issues: 'Issues: read and write',
  'pull requests': 'Contents and Pull requests: read and write',
} as const;

/** What the product can be turned on to do in a project's repository. */
export type GitHubUse = keyof typeof NEEDS;

/**
 * The repository a project's git URL names, when it is on a GitHub host:
 * `https://github.com/owner/name(.git)`, `git@github.com:owner/name.git`, or
 * the same on a GitHub Enterprise host.
 */
export function gitHubRepositoryOf(url: string): GitHubRepository | null {
  if ((hostedRepository(url)?.kind ?? 'github') !== 'github') return null; // GitLab, Bitbucket and others: known to be none
  const m = /^(?:(https?):\/\/([^/@\s]+)\/|git@([^:\s]+):)([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+?)(?:\.git)?\/?$/.exec(url.trim());
  const host = m ? normalizeHost(m[2] ?? m[3] ?? '') : null;
  return m && host ? { host, owner: m[4]!, name: m[5]!, web: `${m[1] ?? 'https'}://${host}` } : null;
}

/** The same of a project, or why there is none. */
export function repositoryOfProject(project: Pick<ProjectRecord, 'name' | 'repository'>): GitHubRepository {
  const repository = gitHubRepositoryOf(project.repository);
  if (!repository) throw new GitHubError(400, `${project.name} is not a repository on a GitHub host (its address is ${project.repository}): only GitHub and GitHub Enterprise are supported.`, 'NOT_A_GITHUB_REPOSITORY');
  return repository;
}

/** Where a GitHub host keeps its REST API: api.github.com, or `/api/v3` on an Enterprise host. */
export function defaultApiUrl(host: string): string {
  return host === 'github.com' ? 'https://api.github.com' : `https://${host}/api/v3`;
}

// ── Tokens ────────────────────────────────────────────────────────────────

const asListed = ({ host, apiUrl, createdAt, createdBy }: StoredToken): GitHubHost => ({ host, api_url: apiUrl ?? defaultApiUrl(host), created_at: createdAt, created_by: createdBy });

export async function listHosts(): Promise<GitHubHost[]> {
  return (await store.all<StoredToken>(TOKENS)).map(asListed).sort((a, b) => inTextOrder(a.host, b.host));
}

export async function setToken(host: string, token: string, by: string, apiUrl?: string): Promise<GitHubHost> {
  const stored: StoredToken = { host, token: encryptSecret(token), ...(apiUrl ? { apiUrl: apiUrl.replace(/\/+$/, '') } : {}), createdAt: nowISO(), createdBy: by };
  await store.set<StoredToken>(TOKENS, host, stored);
  return asListed(stored);
}

export async function deleteToken(host: string): Promise<boolean> {
  return store.delete(TOKENS, host);
}

async function tokenFor(host: string): Promise<{ token: string; apiUrl: string } | null> {
  const stored = await store.get<StoredToken>(TOKENS, host);
  if (!stored) return null;
  try {
    return { token: decryptSecret(stored.token), apiUrl: stored.apiUrl ?? defaultApiUrl(host) };
  } catch {
    throw new GitHubError(409, `The token for ${host} cannot be read with this server's SECRETS_ENCRYPTION_KEY (it changed since the token was saved): save it again.`, 'TOKEN_UNREADABLE');
  }
}

// ── Calls ─────────────────────────────────────────────────────────────────

/** What GitHub says of a refusal: its message, and what it names in it. */
function reasonIn(text: string): string {
  try {
    const parsed: unknown = JSON.parse(text);
    const [message, errors] = [field(parsed, 'message'), field(parsed, 'errors')];
    const named = (Array.isArray(errors) ? errors : []).map((e: unknown) => field(e, 'message')).filter((m) => typeof m === 'string');
    return [message, ...named].filter((m) => typeof m === 'string').join(': ');
  } catch {
    return '';
  }
}

/** One field of an answer; undefined where it has none. */
export function field(answer: unknown, name: string): unknown {
  return answer !== null && typeof answer === 'object' ? new Map(Object.entries(answer)).get(name) : undefined;
}

/** A field that has to be there as a text or a number, or the answer is none. */
export function told(repo: GitHubRepository, answer: unknown, name: string): string {
  const value = field(answer, name);
  if (typeof value !== 'string' && typeof value !== 'number') throw new GitHubError(422, `${repo.host} answered without saying its \`${name}\`.`, 'GITHUB_REFUSED');
  return String(value);
}

/** Ask a repository's host for something, for one use of it: the answer, or a refusal that says what that use needs. */
export async function callGitHub(repo: GitHubRepository, use: GitHubUse, method: string, path: string, body?: unknown): Promise<unknown> {
  const access = await tokenFor(repo.host);
  if (!access) throw new GitHubError(409, `No token for ${repo.host}: an admin saves one in the dashboard under Integrations, GitHub.`, 'NO_TOKEN');
  const res = await safeFetch(`${access.apiUrl}/repos/${encodeURIComponent(repo.owner)}/${encodeURIComponent(repo.name)}${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${access.token}`,
      Accept: 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28',
      'User-Agent': `${PRODUCT.id}-server`,
      ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    signal: AbortSignal.timeout(15_000),
  }).catch((err: unknown) => {
    // Refused by the outbound guard, a name that does not resolve, a timeout: said as what it is
    throw new GitHubError(422, `${repo.host}'s API (${access.apiUrl}) could not be reached: ${err instanceof Error ? err.message : String(err)}.`, 'GITHUB_UNREACHABLE');
  });
  const text = await res.text();
  if (!res.ok) {
    const said = reasonIn(text);
    const why = res.status === 401 ? 'the token was refused (expired or revoked?)'
      : res.status === 403 || res.status === 404 ? `the token cannot reach ${repo.owner}/${repo.name}'s ${use} (it needs ${NEEDS[use]} on that repository)`
        : `HTTP ${res.status}`;
    throw new GitHubError(422, `${repo.host} answered ${res.status}: ${why}${said ? ` (${said})` : ''}.`, 'GITHUB_REFUSED', res.status);
  }
  return text ? JSON.parse(text) : null;
}

/** What the host says of a repository now: whether anyone can read it (`visibility` public, or, where a host does not say it, not `private`), and the branch it starts from. */
export async function lookAt(repo: GitHubRepository, use: GitHubUse): Promise<{ public: boolean; branch: string }> {
  const answer = await callGitHub(repo, use, 'GET', '');
  const [visibility, branch] = [field(answer, 'visibility'), field(answer, 'default_branch')];
  return { public: typeof visibility === 'string' ? visibility === 'public' : field(answer, 'private') !== true, branch: typeof branch === 'string' ? branch : 'main' };
}

/** What may not be read by anyone before it is fixed: neither an issue nor a pull request of it is opened on a public repository. */
export function disclosedPrivately(category: string): boolean {
  return category === 'security' || category === 'privacy';
}
