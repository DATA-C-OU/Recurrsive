/**
 * @module @recurrsive/server/agents/clients
 *
 * Which program asks to act for a person, and where it is answered. A
 * program says who it is in one of two ways, and neither leaves anything
 * here:
 *
 * - by an https address that holds its description (a Client ID Metadata
 *   Document): the site it is on is then known, not only claimed;
 * - by registering (RFC 7591), as clients of earlier versions of the protocol
 *   do: what it says of itself comes back to it signed, as its id. Anyone may
 *   register, so nothing is written down for it.
 *
 * Its name is what it calls itself either way. Where the answer goes is held
 * to what it registered, since that is who gets to act.
 */

import { createHmac, timingSafeEqual } from 'node:crypto';
import { isIP } from 'node:net';
import { z } from 'zod';
import { safeFetch } from '../security/outbound.js';

/** A program that asks, as it is known here. */
export interface Client {
  id: string;
  /** What it calls itself. */
  name: string;
  /** The site its description is on; null when it only says who it is. */
  site: string | null;
  redirects: readonly string[];
}

/** A program that is not known, or asks for what it may not; the message is for the person it sent here. */
export class ClientError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ClientError';
  }
}

const NAME_LENGTH = 60;
const MOST_REDIRECTS = 10;
/** The longest description read. */
const MOST_BYTES = 20_000;
const FETCH_TIMEOUT_MS = 5_000;
/** How long a description that was read is taken for what it still is. */
const KNOWN_FOR_MS = 10 * 60_000;

/** Schemes a browser answers itself, or runs: an address that is no other program's. */
const NOT_A_PROGRAM = new Set(['javascript:', 'data:', 'vbscript:', 'file:', 'blob:', 'filesystem:', 'about:', 'view-source:', 'ftp:', 'ws:', 'wss:']);

/** Whether an address is of the computer it is opened on. */
const isLoopback = (host: string): boolean => host === 'localhost' || host === '[::1]' || (isIP(host) === 4 && host.startsWith('127.'));

/** Whether an answer may be sent there: a site over https, this computer, or a program that opens addresses of its own kind. */
export function mayBeAnswered(address: string): boolean {
  if (!URL.canParse(address)) return false;
  const { protocol, hostname, hash, username, password } = new URL(address);
  if (hash || username || password || NOT_A_PROGRAM.has(protocol)) return false;
  return protocol !== 'http:' || isLoopback(hostname);
}

/** Whether an answer goes to a program on the person's own computer, and so to nobody else. */
export const staysHere = (address: string): boolean => URL.canParse(address) && new URL(address).protocol === 'http:' && isLoopback(new URL(address).hostname);

/** Whether an address asked for is a registered one: the same to the letter, but for the port on this computer, which a program takes as it finds it (RFC 8252, 7.3). */
export function isRegistered(address: string, registered: readonly string[]): boolean {
  if (registered.includes(address)) return true;
  if (!URL.canParse(address)) return false;
  const asked = new URL(address);
  if (asked.protocol !== 'http:' || !isLoopback(asked.hostname)) return false;
  asked.port = '';
  return registered.some((r) => {
    const its = new URL(r);
    its.port = '';
    return its.href === asked.href;
  });
}

const REDIRECTS = z.array(z.string().max(500)).min(1).max(MOST_REDIRECTS);
const ONE_LINE = z.string().transform((s) => s.replace(/\s+/g, ' ').trim().slice(0, NAME_LENGTH));

/** Where a program is answered, as it says it: every address one an answer may go to. */
function redirectsOf(said: unknown): string[] {
  const read = REDIRECTS.safeParse(said);
  if (!read.success || !read.data.every(mayBeAnswered)) {
    throw new ClientError('It does not say where it is to be answered: https addresses, addresses on this computer, or those a program opens itself.');
  }
  return read.data;
}

// ─── Registered ──────────────────────────────────────────────────────────────

const REGISTERED = 'reg.';

const sealOf = (said: string): Buffer => createHmac('sha256', process.env['JWT_SECRET'] ?? 'development').update(`an agent registered here: ${said}`).digest();

/** Registers a program: its id is what it said, signed. */
export function registerClient(said: { client_name?: unknown; redirect_uris?: unknown }): Client {
  const redirects = redirectsOf(said.redirect_uris);
  const name = ONE_LINE.safeParse(said.client_name).data || 'An agent';
  const text = Buffer.from(JSON.stringify([name, redirects])).toString('base64url');
  return { id: `${REGISTERED}${text}.${sealOf(text).toString('base64url')}`, name, site: null, redirects };
}

const SAID = z.tuple([z.string(), z.array(z.string())]);

function registered(id: string): Client {
  const [text = '', seal = ''] = id.slice(REGISTERED.length).split('.');
  const [given, right] = [Buffer.from(seal, 'base64url'), sealOf(text)];
  if (given.length !== right.length || !timingSafeEqual(given, right)) throw new ClientError('It is not registered on this server. Let it register again: remove the server in your agent, and add it anew.');
  const [name, redirects] = SAID.parse(JSON.parse(Buffer.from(text, 'base64url').toString('utf8')));
  return { id, name, site: null, redirects };
}

// ─── Described at an address ─────────────────────────────────────────────────

const DESCRIPTION = z.object({ client_id: z.string(), client_name: ONE_LINE.optional(), redirect_uris: z.unknown() });

const known = new Map<string, { client: Client; until: number }>();
const MOST_KNOWN = 200;

/** Whether an id is an address that can hold a description: https, with a path, and nothing besides. */
function isAddress(id: string): boolean {
  if (!URL.canParse(id)) return false;
  const { protocol, pathname, hash, username, password } = new URL(id);
  return protocol === 'https:' && pathname.length > 1 && !hash && !username && !password;
}

async function described(id: string): Promise<Client> {
  const before = known.get(id);
  if (before && before.until > Date.now()) return before.client;
  const unread = (why: string): ClientError => new ClientError(`It says who it is at ${id}, which could not be read (${why}).`);
  let text: string;
  try {
    const res = await safeFetch(id, { headers: { accept: 'application/json' }, signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) });
    if (res.status !== 200) throw new Error(`it answers ${res.status}`);
    if (Number(res.headers.get('content-length') ?? 0) > MOST_BYTES) throw new Error('it is too long');
    text = await readShort(res.body);
  } catch (err) {
    throw unread(err instanceof Error ? err.message : String(err));
  }
  const read = DESCRIPTION.safeParse(jsonOf(text));
  if (!read.success || read.data.client_id !== id) throw unread('what is there does not describe it');
  const site = new URL(id).hostname;
  const client: Client = { id, name: read.data.client_name || site, site, redirects: redirectsOf(read.data.redirect_uris) };
  if (known.size >= MOST_KNOWN) known.delete(known.keys().next().value ?? '');
  known.set(id, { client, until: Date.now() + KNOWN_FOR_MS });
  return client;
}

/** A body as text, given up on once it is longer than a description is. */
async function readShort(body: AsyncIterable<Uint8Array> | null): Promise<string> {
  const parts: Uint8Array[] = [];
  let length = 0;
  for await (const part of body ?? []) {
    length += part.length;
    if (length > MOST_BYTES) throw new Error('it is too long');
    parts.push(part);
  }
  return Buffer.concat(parts).toString('utf8');
}

function jsonOf(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

/** The program an id is of. @throws {ClientError} when there is none. */
export async function clientOf(id: string): Promise<Client> {
  if (id.startsWith(REGISTERED)) return registered(id);
  if (isAddress(id)) return described(id);
  throw new ClientError('It does not say who it is in a way this server knows.');
}
