/**
 * Asking a server from a computer: where it is, as whom, about which project
 * and what comes back, over a loopback server that answers what a test says.
 */

import { execFileSync } from 'node:child_process';
import { readFileSync, statSync, writeFileSync, mkdirSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { createServer, type IncomingHttpHeaders, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  ApiConnectionError, ApiError, apiOver, connectionFrom, DEFAULT_SERVER_URL, keepLogin, plainRequest, projectHere, readUserConfig,
  REQUEST_TIMEOUT_MS, resolveAuth, resolveServerUrl, savedLogin, streamFrom, userConfigPath, writeUserConfig, type Asker,
} from '../index.js';
import { PRODUCT } from '#core';

interface Heard { method: string; path: string; query: string; headers: IncomingHttpHeaders; body: string }
type Answer = { status?: number; body?: unknown; text?: string; stall?: boolean };

let server: Server;
let url = '';
let heard: Heard[] = [];
let answers: Record<string, Answer | ((request: Heard) => Answer)> = {};
let home = '';

// One of its own for each test: which project was meant is known by a server's address
beforeEach(async () => {
  server = createServer((req, res) => {
    let body = '';
    req.on('data', (piece) => { body += String(piece); });
    req.on('end', () => {
      const at = new URL(req.url ?? '/', 'http://localhost');
      const request = { method: req.method ?? '', path: at.pathname, query: at.search.slice(1), headers: req.headers, body };
      heard.push(request);
      const said = answers[`${request.method} ${request.path}`] ?? { status: 404, body: { error: 'Not Found', message: 'The requested endpoint does not exist.' } };
      const { status = 200, body: json, text, stall } = typeof said === 'function' ? said(request) : said;
      res.writeHead(status, { 'content-type': json === undefined ? 'text/plain' : 'application/json' });
      if (stall) return void res.flushHeaders();
      res.end(json === undefined ? text ?? '' : JSON.stringify(json));
    });
  });
  await new Promise<void>((resolve) => { server.listen(0, '127.0.0.1', resolve); });
  url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  home = await mkdtemp(join(tmpdir(), 'client-'));
  for (const name of [PRODUCT.setting('PROJECT'), PRODUCT.setting('API_KEY'), PRODUCT.setting('API_TOKEN')]) vi.stubEnv(name, undefined);
  vi.stubEnv(PRODUCT.setting('CONFIG_DIR'), join(home, PRODUCT.folder));
  vi.stubEnv(PRODUCT.setting('API_URL'), url);
  heard = [];
  answers = {};
});
afterEach(async () => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  server.closeAllConnections();
  await new Promise((resolve) => { server.close(resolve); });
  await rm(home, { recursive: true, force: true });
});

const program = 'a-program';
const { apiGet, apiGetEnvelope, apiGetList, apiPost, apiDelete } = apiOver<Partial<Asker>>((options) => connectionFrom({ program, ...options }));
const refused = (asked: Promise<unknown>): Promise<ApiError> => asked.then(() => { throw new Error('it was answered'); }, (err: unknown) => { expect(err).toBeInstanceOf(ApiError); return err as ApiError; });

describe('what comes back', () => {
  it('is the data of the envelope, with the rest of it where asked for', async () => {
    answers['GET /api/v1/audit'] = { body: { data: [{ id: 'e1' }], total: 22, limit: 1 } };
    expect(await apiGet('/api/v1/audit')).toEqual([{ id: 'e1' }]);
    expect(await apiGetEnvelope('/api/v1/audit')).toEqual({ data: [{ id: 'e1' }], meta: { total: 22, limit: 1 } });
    expect(await apiGetList('/api/v1/audit')).toEqual({ items: [{ id: 'e1' }], total: 22 });
  });

  it('is the body itself where there is no envelope, and nothing where there is no body', async () => {
    answers = { 'POST /api/v1/analyze': { status: 202, body: { status: 'started' } }, 'DELETE /api/v1/secrets/s1': { status: 204 } };
    expect(await apiPost('/api/v1/analyze', { gitUrl: 'https://example.com/a.git' })).toEqual({ status: 'started' });
    expect([heard[0]!.headers['content-type'], heard[0]!.body]).toEqual(['application/json', '{"gitUrl":"https://example.com/a.git"}']);
    expect(await apiDelete('/api/v1/secrets/s1')).toBeUndefined();
  });

  it('is a refusal with the server\'s words and code, or the text of whatever stands before it', async () => {
    answers = { 'GET /api/v1/secrets': { status: 403, body: { error: 'Forbidden', message: 'This action requires the admin role', code: 'ROLE' } }, 'GET /api/v1/health': { status: 502, text: 'upstream connect error' }, 'GET /api/v1/gate': { status: 400, body: { message: 42 } } };
    expect(await refused(apiGet('/api/v1/secrets'))).toMatchObject({ status: 403, method: 'GET', url: `${url}/api/v1/secrets`, serverMessage: 'This action requires the admin role', serverError: 'Forbidden', serverCode: 'ROLE' });
    expect(await refused(apiGet('/api/v1/health'))).toMatchObject({ status: 502, serverMessage: 'upstream connect error', serverError: 'Bad Gateway' });
    expect(await refused(apiGet('/api/v1/gate'))).toMatchObject({ status: 400, serverMessage: '', serverError: 'Bad Request' });
  });

  it('is waited for thirty seconds, body and all, and then nobody is there', async () => {
    expect(REQUEST_TIMEOUT_MS).toBe(30_000);
    answers['GET /api/v1/projects'] = { stall: true };
    const late: unknown = await apiGet('/api/v1/projects', { timeoutMs: 200 }).catch((err: unknown) => err);
    expect(late).toBeInstanceOf(ApiConnectionError);
    expect(late).toMatchObject({ address: url, reason: 'no complete answer within 0.2 seconds', slow: true });
  });

  it('is told as it is made, one event after the other', async () => {
    answers['POST /api/v1/ask'] = { text: 'data: {"n":1}\n\n: still here\n\ndata: {"n":2}\n\n' };
    const told: unknown[] = [];
    await streamFrom({ program }, '/api/v1/ask', { question: 'why' }, (event) => { told.push(event); });
    expect(told).toEqual([{ n: 1 }, { n: 2 }]);
    answers['POST /api/v1/ask'] = { status: 409, body: { error: 'Conflict', message: 'No model' } };
    expect(await refused(streamFrom({ program }, '/api/v1/ask', {}, () => undefined))).toMatchObject({ status: 409, serverMessage: 'No model' });
  });
});

describe('as whom', () => {
  beforeEach(() => { answers['GET /api/v1/auth/me'] = { body: { data: { id: 'u' } } }; });
  const sent = async (options?: Partial<Asker>): Promise<unknown[]> => {
    await apiGet('/api/v1/auth/me', options);
    const { 'x-api-key': key, authorization, 'user-agent': agent } = heard.at(-1)!.headers;
    expect(agent).toMatch(/^a-program\/\d/);
    return [key, authorization];
  };

  it('is the key of the environment, then its token, then the sign-in kept here', async () => {
    writeUserConfig({ server: `${url}/`, token: 'kept' });
    expect(await sent()).toEqual([undefined, 'Bearer kept']);
    vi.stubEnv(PRODUCT.setting('API_TOKEN'), 'env-token');
    expect(await sent()).toEqual([undefined, 'Bearer env-token']);
    vi.stubEnv(PRODUCT.setting('API_KEY'), 'rk_test');
    expect(await sent()).toEqual(['rk_test', undefined]);
    expect(await sent({ token: 'its own' })).toEqual([undefined, 'Bearer its own']);
    expect(await sent({ token: null })).toEqual([undefined, undefined]);
  });

  it('never sends the sign-in to a server that did not give it', async () => {
    writeUserConfig({ server: `https://${PRODUCT.id}.internal`, token: 'kept' });
    expect(resolveAuth(url)).toEqual({ headers: {}, source: 'none' });
    expect(await sent()).toEqual([undefined, undefined]);
  });

  it('trades the sign-in before it ends, once for several questions at a time, and with no project or credentials', async () => {
    vi.stubEnv(PRODUCT.setting('PROJECT'), 'web');
    answers['POST /oauth/token'] = { body: { access_token: 'next', refresh_token: 'r2', expires_in: 3600 } };
    keepLogin({ server: url, token: 'old', refresh: 'r1', clientId: 'c', until: Date.now() + 1000 });
    await Promise.all([1, 2, 3].map(() => apiGet('/api/v1/auth/me')));
    const traded = heard.filter((r) => r.path === '/oauth/token');
    expect(traded.map((r) => [r.query, r.body, r.headers.authorization])).toEqual([['', 'grant_type=refresh_token&refresh_token=r1&client_id=c', undefined]]);
    expect(heard.filter((r) => r.path !== '/oauth/token').map((r) => r.headers.authorization)).toEqual(Array(3).fill('Bearer next'));
    expect(savedLogin()).toMatchObject({ server: url, token: 'next', refresh: 'r2', clientId: 'c' });
  });

  it('keeps a sign-in the server takes no more, whose refusal says so', async () => {
    answers = { 'POST /oauth/token': { status: 400, body: { error: 'invalid_grant' } }, 'GET /api/v1/auth/me': { status: 401, body: { error: 'Unauthorized', message: 'Signed out' } } };
    keepLogin({ server: url, token: 'old', refresh: 'r1', clientId: 'c', until: Date.now() - 1000 });
    expect(await refused(apiGet('/api/v1/auth/me'))).toMatchObject({ status: 401, serverMessage: 'Signed out' });
    expect(savedLogin()).toMatchObject({ token: 'old', refresh: 'r1' });
  });
});

describe('where', () => {
  it('is the server named, then API_URL, then the one signed in to, then this computer', () => {
    writeUserConfig({ server: 'http://saved:1/' });
    expect(resolveServerUrl('http://flag:2/')).toBe('http://flag:2');
    expect(resolveServerUrl()).toBe(url);
    vi.stubEnv(PRODUCT.setting('API_URL'), undefined);
    expect(resolveServerUrl()).toBe('http://saved:1');
    writeUserConfig({});
    expect(resolveServerUrl()).toBe(DEFAULT_SERVER_URL);
  });

  it('is never taken for empty when it cannot be read: what is saved next would erase it', () => {
    writeUserConfig({ token: 'secret' });
    writeFileSync(userConfigPath(), '{ "token": "sec');
    expect(() => readUserConfig()).toThrow(/cannot be read .*Correct it, or delete it and sign in again/);
    expect(() => keepLogin({ server: url, token: 'new' })).toThrow(/cannot be read/);
    expect(readFileSync(userConfigPath(), 'utf8')).toBe('{ "token": "sec');
  });

  it('is kept for its person alone, also in a file that was there already', () => {
    mkdirSync(join(home, PRODUCT.folder), { recursive: true });
    writeFileSync(userConfigPath(), '{}', { mode: 0o644 });
    writeUserConfig({ token: 'secret' });
    expect(statSync(userConfigPath()).mode & 0o777).toBe(0o600);
    expect(readUserConfig()).toEqual({ token: 'secret' });
  });
});

describe('about which project', () => {
  const several: Answer = { status: 400, body: { error: 'Bad Request', message: 'This server has 2 projects', code: 'PROJECT_REQUIRED' } };
  const projects = [
    { slug: 'api', name: 'API', repository: 'https://github.com/acme/api', branch: null },
    { slug: 'web', name: 'Web', repository: 'https://github.com/acme/web.git', branch: null },
    { slug: 'web-next', name: 'Web, next', repository: 'https://github.com/acme/web', branch: 'next' },
  ];
  const git = (...args: string[]): string => execFileSync('git', ['-C', home, ...args], { encoding: 'utf8' }).trim();
  /** A repository that came from an address, on a branch, where the program runs. */
  const runIn = (origin: string | null, branch = 'main'): void => {
    git('init', '--quiet', '--initial-branch', branch);
    if (origin) git('remote', 'add', 'origin', origin);
    vi.spyOn(process, 'cwd').mockReturnValue(home);
  };
  /** A commit of it. */
  const committed = (): string => {
    git('-c', 'user.name=A', '-c', 'user.email=a@example.test', 'commit', '--quiet', '--allow-empty', '-m', 'one');
    return git('rev-parse', 'HEAD');
  };
  beforeEach(() => {
    answers = { 'GET /api/v1/projects': { body: { data: projects } }, 'GET /api/v1/inbox': (r) => (r.query ? { body: { data: r.query } } : several) };
  });

  it('is the one named', async () => {
    vi.stubEnv(PRODUCT.setting('PROJECT'), 'web app');
    answers['GET /api/v1/findings'] = (r) => ({ body: { data: r.query } });
    expect(await apiGet('/api/v1/findings?limit=5')).toBe('limit=5&project=web%20app');
    expect(await apiGet('/api/v1/findings?project=api')).toBe('project=api');
  });

  it('is the one of the repository it runs in, where the server has several and nobody names one: said once, and known from then on', async () => {
    runIn('git@github.com:acme/web.git');
    const said: string[] = [];
    const onProject = ({ name }: { name: string }) => { said.push(name); };
    expect(await apiGet('/api/v1/inbox', { onProject })).toBe('project=web');
    expect(await apiGet('/api/v1/inbox', { onProject })).toBe('project=web');
    expect(said).toEqual(['Web']);
    expect(heard.map((r) => r.path)).toEqual(['/api/v1/inbox', '/api/v1/projects', '/api/v1/inbox', '/api/v1/inbox']);
  });

  it('is told by the branch between projects of one repository', async () => {
    runIn('https://github.com/acme/web', 'next');
    expect(await projectHere({ program })).toBe('web-next');
  });

  it('is that of the repository a fork was made of, when the fork is none', async () => {
    runIn('git@work:someone/web.git');
    git('remote', 'add', 'upstream', 'https://github.com/acme/web');
    expect(await projectHere({ program })).toBe('web');
  });

  it('is known by the commit it was analyzed at, when the repository goes by another address since', async () => {
    runIn('https://github.com/old-name/api');
    const moved = { ...projects[0], commit: committed() };
    answers['GET /api/v1/projects'] = { body: { data: [moved, { ...projects[1], commit: 'f'.repeat(40) }, { ...projects[2], commit: null }] } };
    expect(await projectHere({ program })).toBe('api');
  });

  it('is asked for between copies of one repository that are projects of their own', async () => {
    runIn('https://github.com/old-name/api');
    const commit = committed();
    answers['GET /api/v1/projects'] = { body: { data: projects.map((p) => ({ ...p, commit })) } };
    expect(await projectHere({ program })).toBeUndefined();
  });

  it.each([['a repository the server does not know', 'https://github.com/acme/other'], ['one that came from nowhere', null]])('is asked for in %s', async (_where, origin) => {
    runIn(origin);
    expect(await refused(apiGet('/api/v1/inbox'))).toMatchObject({ serverCode: 'PROJECT_REQUIRED' });
  });
});

describe('an address the server gave', () => {
  it('is asked with nothing of ours', async () => {
    vi.stubEnv(PRODUCT.setting('API_KEY'), 'rk_test');
    vi.stubEnv(PRODUCT.setting('PROJECT'), 'web');
    answers['GET /.well-known/x'] = { body: { issuer: 'me' } };
    expect(await plainRequest(program, `${url}/.well-known/x?a=1`)).toEqual({ issuer: 'me' });
    expect([heard[0]!.query, heard[0]!.headers['x-api-key'], heard[0]!.headers.authorization]).toEqual(['a=1', undefined, undefined]);
  });
});
