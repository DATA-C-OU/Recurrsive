/**
 * Signing in through the browser, on the real server: the person's part (the
 * dashboard's page, which calls one operation and sends the browser on) is
 * done here by a session of theirs.
 */

import { mkdtemp, rm } from 'node:fs/promises';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createServer } from '#server';
import { issueSessionToken } from '#server/dist/middleware/auth.js';
import { createUser } from '#server/dist/middleware/users.js';
import { keepLogin, readUserConfig, savedLogin } from '#client';
import { apiGet } from '../config.js';
import { SignInError, signInThroughBrowser } from '../sign-in.js';
import { runCli } from './helpers/run-cli.js';
import { PRODUCT } from '#core';

const PASSWORD = 'a long enough password';
let app: Awaited<ReturnType<typeof createServer>>;
let server = '';
let session = '';
let home = '';

beforeAll(async () => {
  vi.stubEnv('JWT_SECRET', 'x'.repeat(48));
  app = await createServer({ logger: false, rateLimitMax: 0 });
  await app.listen({ port: 0, host: '127.0.0.1' });
  server = `http://127.0.0.1:${(app.server.address() as AddressInfo).port}`;
  vi.stubEnv('DASHBOARD_URL', server); // where its page would be: this test is that page
  const ada = await createUser({ username: 'ada', email: 'ada@example.test', password: PASSWORD, role: 'analyst', displayName: 'Ada' });
  session = (await issueSessionToken({ id: ada.id, role: 'analyst', username: 'ada' }, undefined, 'password')).token;
});
afterAll(async () => {
  await app.close();
  vi.unstubAllEnvs();
});
beforeEach(async () => {
  home = await mkdtemp(join(tmpdir(), 'home-'));
  vi.stubEnv(PRODUCT.setting('CONFIG_DIR'), join(home, PRODUCT.folder));
  for (const name of [PRODUCT.setting('API_URL'), PRODUCT.setting('API_KEY'), PRODUCT.setting('API_TOKEN')]) vi.stubEnv(name, undefined);
});
afterEach(async () => {
  vi.restoreAllMocks();
  await rm(home, { recursive: true, force: true });
});

const agents = async (): Promise<Array<{ name: string; opens: string; role: string }>> => (await app.inject({ method: 'GET', url: '/api/v1/agents', headers: { authorization: `Bearer ${session}` } })).json().data;

/** What the person says on the page, and where that sends their browser. */
async function say(address: string, role: string | null): Promise<string> {
  const asks = Object.fromEntries(new URL(address).searchParams);
  const res = await app.inject({ method: 'POST', url: '/api/v1/agents', headers: { authorization: `Bearer ${session}` }, payload: { ...asks, role } });
  return res.json().data.goes_to as string;
}

describe('signing in through the browser', () => {
  it('asks on the page of the dashboard, is answered on this computer, and stays signed in', async () => {
    let shown = '';
    const login = await signInThroughBrowser(server, {
      onAddress: (address) => void say(address, 'analyst').then(async (to) => { shown = await (await fetch(to)).text(); }),
    });
    expect(shown).toContain('You are signed in');
    keepLogin(login);
    expect(await agents()).toMatchObject([{ name: expect.stringMatching(new RegExp(`^${PRODUCT.name} command line on `)), opens: 'api', role: 'analyst' }]);
    expect(await apiGet('/api/v1/auth/me', { server })).toMatchObject({ username: 'ada', role: 'analyst' });

    // An hour later: what it has is traded for the next, with nobody asked
    const before = savedLogin()!;
    keepLogin({ ...before, until: Date.now() + 1000 });
    expect(await apiGet('/api/v1/auth/me', { server })).toMatchObject({ username: 'ada' });
    const after = savedLogin()!;
    expect([after.token === before.token, after.refresh === before.refresh]).toEqual([false, false]);
    expect(after.until! - Date.now()).toBeGreaterThan(50 * 60_000);

    const { output } = await runCli(home, 'logout');
    expect(output).toContain(`Signed out of ${server}.`);
    expect(await agents()).toEqual([]);
    expect(readUserConfig()).toEqual({ server });
  });

  it('takes the address the browser ended at, when that runs on another computer', async () => {
    let paste: (address: string) => void = () => undefined;
    const pasted = new Promise<string>((resolve) => { paste = resolve; });
    const login = await signInThroughBrowser(server, { onAddress: (address) => void say(address, 'viewer').then(paste), pasted });
    expect(login?.token).toMatch(/^ra_/);
    await expect(signInThroughBrowser(server, { onAddress: () => undefined, pasted: Promise.resolve('no idea') })).rejects.toThrow(SignInError);
  });

  it('is told no, and does not take an answer to something else', async () => {
    const answered = (change: (to: URL) => void, role: string | null = 'viewer') => signInThroughBrowser(server, {
      onAddress: (address) => void say(address, role).then((to) => { const url = new URL(to); change(url); return fetch(url); }),
    });
    await expect(answered(() => undefined, null)).rejects.toThrow('It was not allowed.');
    await expect(answered((to) => to.searchParams.set('state', 'another'))).rejects.toThrow('not to what was asked here');
    await expect(answered((to) => to.searchParams.set('iss', 'https://evil.example.test'))).rejects.toThrow('not to what was asked here');
  });
});

describe('signing in with a password', () => {
  it('gives the same as the browser does, and leaves no session open', async () => {
    const sessions = async () => (await app.inject({ method: 'GET', url: '/api/v1/auth/sessions', headers: { authorization: `Bearer ${session}` } })).json().data.length as number;
    const before = await sessions();
    vi.spyOn(process, 'stdin', 'get').mockReturnValue(Readable.from([`${PASSWORD}\n`]) as unknown as typeof process.stdin);
    const { output, exitCode } = await runCli(home, 'login', server, '-u', 'ada', '--password-stdin');
    expect([exitCode, output]).toEqual([0, expect.stringContaining('Signed in as ada (analyst)')]);
    expect(savedLogin()).toMatchObject({ server, token: expect.stringMatching(/^ra_/), refresh: expect.stringMatching(/^rr_/) });
    expect(await sessions()).toBe(before);
    expect((await runCli(home, 'whoami')).output).toContain('Signed in as ada');
  });
});
