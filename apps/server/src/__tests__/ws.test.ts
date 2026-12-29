/**
 * The event stream on the real server: a signed-in client asks for a
 * one-time ticket, opens the socket with it and receives the events of a
 * real analysis and a real decision. The stream ends when the sign-in does.
 * Nothing of the server is replaced; sockets are real (`injectWS`).
 */

import { describe, it, expect, beforeAll, afterAll, afterEach } from 'vitest';
import { cp, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import type { FastifyInstance } from 'fastify';
import type { WebSocket } from '@fastify/websocket';
import { createServer } from '../index.js';
import { createUser, updateUser } from '../middleware/users.js';
import { redactRequestUrl } from '../middleware/audit.js';
import { store } from '../store.js';
import { checkListeners, listenerCount } from '../ws/events.js';
import { SOCKET_TICKET_TTL_SECONDS, clearSocketTickets, issueSocketTicket, redeemSocketTicket } from '../ws/tickets.js';
import { eventually } from './helpers/eventually.js';
import { PRODUCT } from '#core';

const FIXTURE = resolve(__dirname, '../../../../packages/engine/src/__tests__/fixtures/sample-app');
const PASSWORD = 'correct horse battery staple 42';

let app: FastifyInstance;
let dir = '';
const open: WebSocket[] = [];

interface Message { type: string; timestamp: string; data: Record<string, unknown>; project?: { id: string | null; name: string } }
interface Stream { ws: WebSocket; messages: Message[]; closed: Promise<{ code: number; reason: string }> }

/** Open the stream as a client does; messages are collected from the first one. */
async function listen(query: string): Promise<Stream> {
  const messages: Message[] = [];
  let closed!: Stream['closed'];
  const ws = await app.injectWS(`/ws${query}`, {}, {
    onInit: (socket: WebSocket) => {
      socket.on('message', (raw) => messages.push(JSON.parse(String(raw)) as Message));
      // A browser answers a ping by itself; the injected client is told to
      socket.on('ping', (data) => socket.pong(data));
      closed = new Promise((done) => socket.on('close', (code, reason) => done({ code, reason: String(reason) })));
    },
  });
  open.push(ws);
  return { ws, messages, closed };
}

async function until(what: string, check: () => boolean | Promise<boolean>): Promise<void> {
  await eventually(async () => {
    if (await check()) return true;
  }, what);
}

async function person(username: string, role: 'viewer' | 'analyst' | 'admin') {
  const user = await createUser({ username, email: `${username}@example.test`, password: PASSWORD, role });
  const login = await app.inject({ method: 'POST', url: '/api/v1/auth/login', payload: { username, password: PASSWORD } });
  expect(login.statusCode, login.body).toBe(200);
  return { id: user.id, headers: { authorization: `Bearer ${login.json().data.token as string}` } };
}

async function ticketFor(headers: Record<string, string>): Promise<string> {
  const res = await app.inject({ method: 'POST', url: '/api/v1/auth/ws-ticket', headers });
  expect(res.statusCode, res.body).toBe(201);
  expect(res.headers['cache-control']).toBe('no-store');
  expect(res.json().data.expires_in).toBe(SOCKET_TICKET_TTL_SECONDS);
  return res.json().data.ticket as string;
}

beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), 'ws-'));
  await cp(FIXTURE, dir, { recursive: true });
  process.env[PRODUCT.setting('ALLOWED_PATHS')] = tmpdir();
  app = await createServer({ logger: false, rateLimitMax: 0 });
  await app.ready();
});

afterEach(async () => {
  for (const ws of open.splice(0)) ws.terminate();
  await until('the sockets to close', () => listenerCount() === 0);
  clearSocketTickets();
});

afterAll(async () => {
  await app.close();
  await rm(dir, { recursive: true, force: true });
});

describe('opening the stream', () => {
  it('needs a ticket: none, a made-up one and a session token in the address are all refused', async () => {
    const viewer = await person('ws-refused', 'viewer');
    const token = viewer.headers.authorization.slice(7);
    for (const query of ['', '?ticket=made-up', `?token=${token}`, `?ticket=${token}`]) {
      const stream = await listen(query);
      const { code, reason } = await stream.closed;
      expect(code, query).toBe(4001);
      expect(reason).toContain('/api/v1/auth/ws-ticket');
      expect(stream.messages).toEqual([]);
    }
    expect(listenerCount()).toBe(0);
  });

  it('a ticket is asked for signed in, by any role, and never without', async () => {
    expect((await app.inject({ method: 'POST', url: '/api/v1/auth/ws-ticket' })).statusCode).toBe(401);
    const viewer = await person('ws-viewer', 'viewer');
    const ticket = await ticketFor(viewer.headers);
    expect(ticket).toMatch(/^[A-Za-z0-9_-]{43}$/);

    const stream = await listen(`?ticket=${ticket}`);
    await until('the first message', () => stream.messages.length > 0);
    expect(stream.messages[0]).toMatchObject({ type: 'connected', data: {} });
    expect(listenerCount()).toBe(1);
  });

  it('a ticket opens one socket, once', async () => {
    const viewer = await person('ws-once', 'viewer');
    const ticket = await ticketFor(viewer.headers);
    const first = await listen(`?ticket=${ticket}`);
    await until('the first message', () => first.messages.length > 0);
    const second = await listen(`?ticket=${ticket}`);
    expect((await second.closed).code).toBe(4001);
    expect(listenerCount()).toBe(1);
  });

  it('a ticket stops working after half a minute, and is spent by the try', () => {
    const at = Date.parse('2026-12-08T10:00:00Z');
    const late = issueSocketTicket({ userId: 'u1' }, at)!;
    expect(redeemSocketTicket(late, at + SOCKET_TICKET_TTL_SECONDS * 1000)).toBeNull();
    expect(redeemSocketTicket(late, at + 1)).toBeNull(); // the late try spent it
    const inTime = issueSocketTicket({ userId: 'u1', sessionId: 's1' }, at)!;
    expect(redeemSocketTicket(inTime, at + SOCKET_TICKET_TTL_SECONDS * 1000 - 1)).toEqual({ userId: 'u1', sessionId: 's1' });
  });

  it('refuses more tickets while a thousand wait to be used, and gives them again once those have expired', async () => {
    const viewer = await person('ws-flood', 'viewer');
    const at = Date.now();
    for (let i = 0; i < 1000; i++) expect(issueSocketTicket({ userId: viewer.id }, at)).not.toBeNull();
    const refused = await app.inject({ method: 'POST', url: '/api/v1/auth/ws-ticket', headers: viewer.headers });
    expect(refused.statusCode).toBe(429);
    expect(refused.json().code).toBe('TOO_MANY_TICKETS');
    expect(refused.headers['retry-after']).toBe(String(SOCKET_TICKET_TTL_SECONDS));
    expect(issueSocketTicket({ userId: viewer.id }, at + SOCKET_TICKET_TTL_SECONDS * 1000)).not.toBeNull();
  });

  it('holds at most MAX_SOCKETS_PER_ACCOUNT streams for one account and MAX_SOCKETS on the server; one more is closed saying which', async () => {
    process.env[PRODUCT.setting('MAX_SOCKETS_PER_ACCOUNT')] = '2';
    process.env[PRODUCT.setting('MAX_SOCKETS')] = '3';
    try {
      const one = await person('ws-cap-one', 'viewer');
      const other = await person('ws-cap-other', 'viewer');
      const third = await person('ws-cap-third', 'viewer');
      const open = async (headers: Record<string, string>) => {
        const stream = await listen(`?ticket=${await ticketFor(headers)}`);
        await until('the first message or the close', () => stream.messages.length > 0 || stream.ws.readyState === stream.ws.CLOSED);
        return stream;
      };
      await open(one.headers);
      await open(one.headers);
      const overAccount = await open(one.headers);
      expect(await overAccount.closed).toEqual({ code: 4029, reason: `This account has 2 event streams open, its limit (${PRODUCT.setting('MAX_SOCKETS_PER_ACCOUNT')}); close one first` });
      expect(overAccount.messages).toEqual([]);
      expect(listenerCount()).toBe(2);
      // another account still gets one, up to the server's limit
      const second = await open(other.headers);
      expect(second.messages[0]).toMatchObject({ type: 'connected' });
      const overServer = await open(third.headers);
      expect(await overServer.closed).toEqual({ code: 4029, reason: `The server has 3 event streams open, its limit (${PRODUCT.setting('MAX_SOCKETS')}); try again later` });
      expect(listenerCount()).toBe(3);
    } finally {
      delete process.env[PRODUCT.setting('MAX_SOCKETS_PER_ACCOUNT')];
      delete process.env[PRODUCT.setting('MAX_SOCKETS')];
    }
  });

  it('an API key can ask for a ticket and listen', async () => {
    const analyst = await person('ws-key', 'analyst');
    const created = await app.inject({ method: 'POST', url: '/api/v1/api-keys', headers: analyst.headers, payload: { name: 'pipeline' } });
    expect(created.statusCode, created.body).toBe(201);
    const stream = await listen(`?ticket=${await ticketFor({ 'x-api-key': created.json().data.key as string })}`);
    await until('the first message', () => stream.messages.length > 0);
    expect(stream.messages[0]!.type).toBe('connected');

    // The stream ends with the key
    expect((await app.inject({ method: 'DELETE', url: `/api/v1/api-keys/${created.json().data.id as string}`, headers: analyst.headers })).statusCode).toBeLessThan(300);
    await checkListeners();
    expect((await stream.closed).code).toBe(4001);
  });

  it('the ticket never reaches a log or the audit trail, and asking for one is not recorded as a change', async () => {
    expect(redactRequestUrl('/ws?ticket=Zm9vYmFyYmF6cXV4&x=1')).toBe('/ws?ticket=%5BREDACTED%5D&x=1');
    const viewer = await person('ws-audit', 'viewer');
    await ticketFor(viewer.headers);
    const mine = (e: { url: string; userId?: string }) => e.url === '/api/v1/auth/ws-ticket' && e.userId === viewer.id;
    await until('the request to be recorded', async () => (await store.all<{ url: string; userId?: string }>('audit_reads')).some(mine));
    expect((await store.all<{ url: string; userId?: string }>('audit_events')).some(mine)).toBe(false);
  });
});

describe('what a listener receives', () => {
  it('the events of an analysis and of a decision, each with its project, to every listener', async () => {
    const admin = await person('ws-admin', 'admin');
    const viewer = await person('ws-watcher', 'viewer');
    const a = await listen(`?ticket=${await ticketFor(admin.headers)}`);
    const b = await listen(`?ticket=${await ticketFor(viewer.headers)}`);
    await until('both to be connected', () => a.messages.length > 0 && b.messages.length > 0);

    const started = await app.inject({ method: 'POST', url: '/api/v1/analyze', headers: admin.headers, payload: { path: dir } });
    expect(started.statusCode, started.body).toBe(202);
    await until('the analysis to finish on both streams', () => [a, b].every((s) => s.messages.some((m) => m.type === 'analysis:complete' || m.type === 'analysis:error')));

    for (const stream of [a, b]) {
      const types = stream.messages.map((m) => m.type);
      expect(types[0]).toBe('connected');
      expect(types).toContain('analysis:started');
      expect(types).toContain('analysis:progress');
      expect(types.at(-1)).toBe('analysis:complete');
      expect(types.indexOf('analysis:started')).toBeLessThan(types.indexOf('analysis:complete'));
      const done = stream.messages.at(-1)!;
      expect(done.project?.name).toBeTruthy();
      expect(done.data['findingCount']).toBeGreaterThan(0);
      // Where the server keeps the code is nobody's business on the stream
      expect(JSON.stringify(stream.messages)).not.toContain(dir);
    }

    const opportunities = (await app.inject({ method: 'GET', url: '/api/v1/opportunities?limit=1', headers: admin.headers })).json().data as Array<{ id: string }>;
    const decided = await app.inject({ method: 'PATCH', url: `/api/v1/opportunities/${opportunities[0]!.id}`, headers: admin.headers, payload: { status: 'accepted' } });
    expect(decided.statusCode, decided.body).toBe(200);
    await until('the decision on both streams', () => [a, b].every((s) => s.messages.at(-1)!.type === 'opportunity:updated'));
    expect(b.messages.at(-1)).toMatchObject({ type: 'opportunity:updated', data: { id: opportunities[0]!.id, to: 'accepted' } });
  });

  it('nothing a client sends is answered', async () => {
    const viewer = await person('ws-talker', 'viewer');
    const stream = await listen(`?ticket=${await ticketFor(viewer.headers)}`);
    await until('the first message', () => stream.messages.length > 0);
    stream.ws.send(JSON.stringify({ type: 'subscribe' }));
    stream.ws.send('not json');
    await new Promise((r) => setTimeout(r, 100));
    expect(stream.messages).toHaveLength(1);
    expect(listenerCount()).toBe(1);
  });
});

describe('the stream ends with the sign-in', () => {
  it('signing out closes the socket at the next check, with the code that says "not signed in"', async () => {
    const viewer = await person('ws-leaver', 'viewer');
    const stream = await listen(`?ticket=${await ticketFor(viewer.headers)}`);
    await until('the first message', () => stream.messages.length > 0);

    await checkListeners();
    expect(listenerCount()).toBe(1); // still signed in: still listening
    await new Promise((r) => setTimeout(r, 50)); // its answer to that round's ping arrives

    expect((await app.inject({ method: 'POST', url: '/api/v1/auth/logout', headers: viewer.headers })).statusCode).toBe(204);
    await checkListeners();
    expect(await stream.closed).toEqual({ code: 4001, reason: 'Signed out' });
    expect(listenerCount()).toBe(0);
  });

  it('a disabled account stops listening, and its ticket opens nothing', async () => {
    const viewer = await person('ws-disabled', 'viewer');
    const stream = await listen(`?ticket=${await ticketFor(viewer.headers)}`);
    await until('the first message', () => stream.messages.length > 0);
    const waiting = await ticketFor(viewer.headers);

    await updateUser(viewer.id, { status: 'disabled' });
    await checkListeners();
    expect((await stream.closed).code).toBe(4001);
    expect((await (await listen(`?ticket=${waiting}`)).closed).code).toBe(4001);
  });

  it('a listener that stops answering is dropped', async () => {
    const viewer = await person('ws-silent', 'viewer');
    const stream = await listen(`?ticket=${await ticketFor(viewer.headers)}`);
    await until('the first message', () => stream.messages.length > 0);
    stream.ws.pause(); // a client that no longer reads, so no longer answers pings
    await checkListeners(); // pinged
    await new Promise((r) => setTimeout(r, 50));
    await checkListeners(); // no answer since: gone
    expect(listenerCount()).toBe(0);
  });
});
