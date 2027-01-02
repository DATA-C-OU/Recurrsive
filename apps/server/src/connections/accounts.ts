/**
 * Who the product is in each system a team works in: one token for each host,
 * given by an admin, proven as it is given, stored encrypted and never
 * returned or logged. It acts for whoever made it, and can do what that
 * person let it: each use says what it needs, and a refusal names it. Every
 * request goes through the outbound guard (public addresses only, no
 * redirects followed).
 */

import { PRODUCT, cloneAddress, hostedRepository, inTextOrder, nowISO, type HostedRepository } from '#core';
import { decryptSecret, encryptSecret } from '../secret-box.js';
import { safeFetch } from '../security/outbound.js';
import { store } from '../store.js';
import { reasonIn } from './answers.js';
import { ConnectionError } from './refusals.js';
import type { Ask, Person, Place, System, SystemId, Use } from './system.js';
import { SYSTEMS, systemOf } from './systems.js';

const ACCOUNTS = 'connections';

interface Stored {
  system: SystemId;
  host: string;
  token: string; // encrypted
  /** Of the token's account, where the system signs with it. */
  email?: string;
  /** Its API, when not where its kind keeps it (an install served at another path). */
  apiUrl?: string;
  person: Person;
  createdAt: string;
  createdBy: string;
}

/** An account, ready to be asked as. */
export interface Account extends Pick<Stored, 'system' | 'host' | 'person'> {
  token: string;
  email?: string;
  apiUrl?: string;
}

/** An account as it is listed: where, whose, and since when; never the token. */
export interface AccountListed {
  system: SystemId;
  host: string;
  /** Whose token it is: what is done appears as theirs. */
  acts_as: string;
  api_url: string;
  created_at: string;
  created_by: string;
}

/** Where an admin connects one, as the pages call it. */
export const WHERE = 'Integrations, Issues and pull requests';

const keyOf = (system: SystemId, host: string): string => `${system} ${host}`;
const apiOf = ({ system, host, apiUrl }: Pick<Stored, 'system' | 'host' | 'apiUrl'>): string => apiUrl ?? systemOf(system).api(host);
const asListed = (stored: Stored): AccountListed => ({
  system: stored.system, host: stored.host, acts_as: stored.person.name, api_url: apiOf(stored), created_at: stored.createdAt, created_by: stored.createdBy,
});

// ── Asking ───────────────────────────────────────────────────────────────

/** A page where an answer should be, or the way to one: Azure DevOps sends whoever it does not know to sign in. */
const aPage = (system: System, host: string): string =>
  `${host} answered with a page and not as ${system.name}'s API does: it does not take the token (wrong, expired or revoked?), or this is not its address.`;

/** Why a system said no, in words: what the use lacks where that is it, and what the system itself says. */
function refusal(system: System, host: string, status: number, answer: unknown, use: Use | null, place: Pick<Place, 'name'> | undefined): string {
  if (status >= 300 && status < 400) return aPage(system, host);
  const said = reasonIn(answer).join('; ');
  const needs = use && system.needs[use];
  const why = status === 401 ? `it does not take the token${system.asksEmail ? ' with this e-mail address' : ''} (wrong, expired or revoked?)`
    : (status === 403 || status === 404) && place ? `the token cannot reach ${use === 'reviews' ? `the ${system.reviews?.calls ?? 'pull request'}s` : 'the issues'} of ${place.name}${needs ? ` (it needs ${needs})` : ''}`
      : `HTTP ${status}`;
  return `${host} answered ${status}: ${why}${said ? ` (${said})` : ''}.`;
}

/** One request to a system, signed or not. @throws {ConnectionError} CONNECTION_UNREACHABLE */
async function send(system: System, api: string, path: string, init: Omit<RequestInit, 'headers'> & { headers?: Record<string, string> } = {}): Promise<Awaited<ReturnType<typeof safeFetch>>> {
  try {
    return await safeFetch(`${api}${path}`, { ...init, headers: { Accept: 'application/json', 'User-Agent': `${PRODUCT.id}-server`, ...init.headers }, signal: AbortSignal.timeout(15_000) } as Parameters<typeof safeFetch>[1]);
  } catch (err) {
    // Refused by the outbound guard, a name that does not resolve, a timeout: said as what it is
    throw new ConnectionError(422, `${system.name} (${api}) could not be reached: ${err instanceof Error ? (err.cause instanceof Error ? err.cause.message : err.message) : String(err)}.`, 'CONNECTION_UNREACHABLE');
  }
}

/** Asks a system as an account, for one use of it and about one place in it. */
export function asking(account: Omit<Account, 'person'>, use: Use | null = null, place?: Pick<Place, 'name'>): Ask {
  const system = systemOf(account.system);
  const api = apiOf(account);
  return Object.assign(async (method: string, path: string, body?: unknown): Promise<unknown> => {
    const res = await send(system, api, path, {
      method,
      headers: { ...system.signs(account.token, account.email), ...(body === undefined ? {} : { 'Content-Type': Array.isArray(body) ? 'application/json-patch+json' : 'application/json' }) }, // a list is a JSON Patch: nothing else is sent as one
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    const text = await res.text();
    let answer: unknown = null;
    try {
      answer = text ? JSON.parse(text) : null;
    } catch {
      if (res.ok) throw new ConnectionError(422, aPage(system, account.host), 'CONNECTION_REFUSED');
    }
    if (!res.ok) throw new ConnectionError(422, refusal(system, account.host, res.status, answer, use, place), 'CONNECTION_REFUSED');
    return answer;
  }, {
    byAnyone: async (path: string): Promise<boolean> => {
      const res = await send(system, api, path);
      await res.body?.cancel();
      return res.ok;
    },
  });
}

// ── Accounts ─────────────────────────────────────────────────────────────

export async function listAccounts(): Promise<AccountListed[]> {
  return (await store.all<Stored>(ACCOUNTS)).map(asListed).sort((a, b) => inTextOrder(a.host, b.host) || inTextOrder(a.system, b.system));
}

/** Save a token: the system is asked whose it is first, so one that is not taken is not kept. */
export async function saveAccount(asked: Omit<Account, 'person'>, by: string): Promise<AccountListed> {
  const { system, host, token, email, apiUrl } = asked;
  const its = await systemOf(system).who(asking(asked), host);
  // Where a system does not say the address of its account, the one it signs in with is it
  const person: Person = { name: its.name, email: its.email ?? email ?? null };
  const stored: Stored = { system, host, token: encryptSecret(token), ...(email ? { email } : {}), ...(apiUrl ? { apiUrl } : {}), person, createdAt: nowISO(), createdBy: by };
  // One host is one system: a token of another kind for the same host was a mistake, and this is its correction
  for (const other of SYSTEMS) if (other.id !== system) await store.delete(ACCOUNTS, keyOf(other.id, host));
  await store.set<Stored>(ACCOUNTS, keyOf(system, host), stored);
  return asListed(stored);
}

export const deleteAccount = (system: SystemId, host: string): Promise<boolean> => store.delete(ACCOUNTS, keyOf(system, host));

/** The account a place is asked as. @throws {ConnectionError} NO_ACCOUNT, TOKEN_UNREADABLE */
export async function accountFor({ system, host }: Pick<Place, 'system' | 'host'>): Promise<Account> {
  const stored = await store.get<Stored>(ACCOUNTS, keyOf(system, host));
  if (!stored) throw new ConnectionError(409, `No token for ${host}: an admin saves one in the dashboard under ${WHERE}.`, 'NO_ACCOUNT');
  try {
    return { ...stored, token: decryptSecret(stored.token) };
  } catch {
    throw new ConnectionError(409, `The token for ${host} cannot be read with this server's SECRETS_ENCRYPTION_KEY (it changed since the token was saved): save it again.`, 'TOKEN_UNREADABLE');
  }
}

/** Asks about a place, for one use of it, as the account its host has. */
export const askAbout = async (place: Place, use: Use): Promise<Ask> => asking(await accountFor(place), use, place);

// ── Where a project's repository is ──────────────────────────────────────

const ADDRESS = /^(?:https?:\/\/(?:[^/@\s]+@)?([^/\s]+)\/|git@([^:\s]+):)([\w.~-]+(?:\/[\w.~-]+)+)\/?$/i;

/**
 * The repository an address names, in the system its host is: the one an
 * admin connected there, or what the host's name says (`github.com`,
 * `gitlab.example.com`). Null for an address of no such system.
 */
export function repositoryAt(address: string, accounts: ReadonlyArray<Pick<Place, 'system' | 'host'>>): Place | null {
  for (const system of SYSTEMS) {
    const its = system.reads?.(address);
    if (its) return { system: system.id, ...its, name: its.at };
  }
  const m = ADDRESS.exec(cloneAddress(address));
  const host = (m?.[1] ?? m?.[2])?.toLowerCase();
  const path = m?.[3]?.replace(/\.git$/i, '');
  if (!host || !path) return null;
  const named = hostedRepository(address)?.kind;
  const system = accounts.find((a) => a.host === host)?.system ?? SYSTEMS.find((s) => s.id === named)?.id;
  if (!system || !systemOf(system).reviews) return null;
  // Only GitLab keeps a repository in groups within groups
  if (system !== 'gitlab' && path.split('/').length !== 2) return null;
  return { system, host, at: path, name: path };
}

/** The same, as whoever links to its code needs it; null where its host's addresses are not known. */
export function pagesOf(address: string, place: Place | null): HostedRepository | null {
  const known = hostedRepository(address);
  return known ?? (place && (place.system === 'github' || place.system === 'gitlab') ? { kind: place.system, web: systemOf(place.system).page?.(place) ?? '' } : null);
}
