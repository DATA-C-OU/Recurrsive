/**
 * @module cli/sign-in
 *
 * How the command line comes to act for a person: as any program does here.
 * It opens the dashboard, they sign in there the way they always do and say
 * yes, and what it gets is traded for the next as long as it is used. Where
 * there is no browser it says the same with a name and a password.
 *
 * OAuth 2.1 with S256 (RFC 8252 for the answer on this computer); the server
 * says where to ask at `/.well-known/oauth-authorization-server`.
 */

import { spawn } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { createServer } from 'node:http';
import { hostname } from 'node:os';
import { apiPost, ApiError, plainRequest, type Login } from './config.js';
import { PRODUCT } from '#core';

/** How long a person has to answer in the browser. */
const ANSWER_WITHIN_MS = 5 * 60_000;

/** Where a server is asked, as it says itself. */
interface Asked { issuer: string; authorization_endpoint: string; token_endpoint: string; registration_endpoint: string; revocation_endpoint: string }

/** A sign-in that did not happen; the message says why and what to do. */
export class SignInError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SignInError';
  }
}

/** Where a server is asked; null when it does not know where its dashboard is, so that nobody can be. */
async function whereToAsk(server: string): Promise<Asked | null> {
  try {
    const at = await plainRequest<Asked>(`${server}/.well-known/oauth-authorization-server`);
    // It speaks for the address it was asked at, and for no other (RFC 8414, 3.3)
    if (at.issuer !== new URL(server).origin) throw new SignInError(`${server} answers for ${at.issuer}. Sign in there: ${PRODUCT.command} login ${at.issuer}`);
    return at;
  } catch (err) {
    if (err instanceof ApiError && err.status === 404) return null;
    throw err;
  }
}

/** Where a server's dashboard is, for a link to one of its pages; null when it does not say. */
export async function dashboardOf(server: string): Promise<string | null> {
  const at = await whereToAsk(server).catch(() => null);
  return at ? new URL(at.authorization_endpoint).origin : null;
}

/** What this program asks with, once: who it is, where it is answered, and what shows later that it is the one that asked. */
async function begin(at: Asked, server: string, redirect: string) {
  const { client_id: clientId } = await plainRequest<{ client_id: string }>(at.registration_endpoint, { client_name: `${PRODUCT.name} command line on ${hostname()}`, redirect_uris: [redirect] });
  const verifier = randomBytes(32).toString('base64url');
  const state = randomBytes(16).toString('base64url');
  const asks = {
    response_type: 'code', client_id: clientId, redirect_uri: redirect, state, resource: `${new URL(server).origin}/api/v1`,
    code_challenge: createHash('sha256').update(verifier).digest('base64url'), code_challenge_method: 'S256',
  };
  /** Trades the answer for what it is good for. */
  const collect = async (answer: URLSearchParams): Promise<Login> => {
    if (answer.get('state') !== state || answer.get('iss') !== at.issuer) throw new SignInError(`The answer is not to what was asked here. Run \`${PRODUCT.command} login\` again.`);
    if (answer.get('error')) throw new SignInError(answer.get('error') === 'access_denied' ? 'It was not allowed.' : `The server answered: ${answer.get('error')}`);
    const body = new URLSearchParams({ grant_type: 'authorization_code', code: answer.get('code') ?? '', client_id: clientId, redirect_uri: redirect, code_verifier: verifier });
    return loginOf(server, clientId, await plainRequest<Passes>(at.token_endpoint, body));
  };
  return { asks, collect };
}

interface Passes { access_token: string; refresh_token: string; expires_in: number }

const loginOf = (server: string, clientId: string, { access_token: token, refresh_token: refresh, expires_in: seconds }: Passes): Login => ({ server, token, refresh, clientId, until: Date.now() + seconds * 1000 });

const page = (says: string): string => `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${PRODUCT.name}</title><style>:root{color-scheme:light dark}body{font:1rem system-ui;max-width:30rem;margin:20vh auto;padding:0 1.5rem}</style><h1>${says}</h1><p>Go back to the terminal: this page can be closed.</p></html>`;

/** Waits on this computer for the browser to bring the answer. */
async function listen(): Promise<{ redirect: string; answer: Promise<URLSearchParams>; close: () => void }> {
  let bring: (answer: URLSearchParams) => void = () => undefined;
  const answer = new Promise<URLSearchParams>((resolve) => { bring = resolve; });
  const server = createServer((req, res) => {
    const url = new URL(req.url ?? '/', 'http://localhost');
    if (url.pathname !== '/callback') return void res.writeHead(404).end();
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' }).end(page(url.searchParams.get('error') ? 'Not allowed' : 'You are signed in'));
    bring(url.searchParams);
  });
  await new Promise<void>((resolve, reject) => server.once('error', reject).listen(0, '127.0.0.1', resolve));
  const address = server.address();
  if (address === null || typeof address === 'string') throw new SignInError('This computer gives no port to listen on.');
  return { redirect: `http://127.0.0.1:${address.port}/callback`, answer, close: () => { server.close(); server.closeAllConnections(); } };
}

/** Opens an address in the person's browser. Whether it did is not known: the address is shown as well. */
export function openInBrowser(address: string): void {
  const [command, ...args] = process.platform === 'darwin' ? ['open', address] : process.platform === 'win32' ? ['rundll32', 'url.dll,FileProtocolHandler', address] : ['xdg-open', address];
  spawn(command!, args, { stdio: 'ignore', detached: true }).once('error', () => undefined).unref();
}

export interface BrowserSignIn {
  /** Called with the address where the person is asked. */
  onAddress: (address: string) => void;
  /** An address the person pastes: where the browser ended, when it runs on another computer than this one. */
  pasted?: Promise<string>;
}

/**
 * Signs in through the browser. Null when the server cannot send anybody to
 * a dashboard: a name and a password are left then.
 */
export async function signInThroughBrowser(server: string, { onAddress, pasted }: BrowserSignIn): Promise<Login | null> {
  const at = await whereToAsk(server);
  if (!at) return null;
  const here = await listen();
  let late: NodeJS.Timeout | undefined;
  try {
    const { asks, collect } = await begin(at, server, here.redirect);
    onAddress(`${at.authorization_endpoint}?${new URLSearchParams(asks).toString()}`);
    const answer = await Promise.race([
      here.answer,
      ...(pasted ? [pasted.then((address) => {
        if (!URL.canParse(address)) throw new SignInError('That is not an address. Paste all of the one the browser ended at.');
        return new URL(address).searchParams;
      })] : []),
      new Promise<never>((_, reject) => { late = setTimeout(() => reject(new SignInError(`Nobody answered within 5 minutes. Run \`${PRODUCT.command} login\` again.`)), ANSWER_WITHIN_MS); }),
    ]);
    return await collect(answer);
  } finally {
    clearTimeout(late);
    here.close();
  }
}

/**
 * Signs in with a name and a password: the session they open says yes to
 * this program in its person's place, and ends.
 */
export async function signInWithPassword(server: string, username: string, password: string): Promise<Login> {
  const { token, user } = await apiPost<{ token: string; user: { role: string } }>('/api/v1/auth/login', { username, password }, { server, token: null });
  const at = await whereToAsk(server);
  // A server without a dashboard gives a session alone, which works an hour
  if (!at) return { server, token };
  try {
    const { asks, collect } = await begin(at, server, 'http://127.0.0.1/callback');
    const { goes_to: to } = await apiPost<{ goes_to: string }>('/api/v1/agents', { ...asks, role: user.role }, { server, token });
    return await collect(new URL(to).searchParams);
  } finally {
    await apiPost('/api/v1/auth/logout', undefined, { server, token });
  }
}

/** Gives back what this program gets in with. */
export async function signOut({ server, token, refresh }: Login): Promise<void> {
  const at = refresh ? await whereToAsk(server) : null;
  if (at && refresh) await plainRequest(at.revocation_endpoint, new URLSearchParams({ token: refresh }));
  else await apiPost('/api/v1/auth/logout', undefined, { server, token });
}
