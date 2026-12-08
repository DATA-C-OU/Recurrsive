/**
 * Which client address the server believes, on the real server: with
 * TRUST_PROXY=1 a private-network proxy's X-Forwarded-For is believed for one
 * hop; a client reaching the server directly from a public address cannot
 * forge it (Fastify ≥ 5.12 trusts nothing for a bare hop count, which would
 * have put every client behind the proxy into one rate-limit bucket). Behind
 * a CDN as well (two proxies), TRUST_PROXY lists who may be believed: the
 * private network and the CDN's own addresses.
 */

import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { createServer, isPrivateAddress, parseTrustProxy } from '../index.js';

let app: FastifyInstance;

beforeAll(async () => {
  process.env['TRUST_PROXY'] = '1';
  app = await createServer({ logger: false, rateLimitMax: 0 });
  app.get('/__ip', { config: { access: 'public' } }, async (request) => ({ ip: request.ip }));
  await app.ready();
});
afterAll(async () => {
  delete process.env['TRUST_PROXY'];
  await app.close();
});

const ipOf = async (remoteAddress: string, forwarded?: string) =>
  (await app.inject({ method: 'GET', url: '/__ip', remoteAddress, ...(forwarded ? { headers: { 'x-forwarded-for': forwarded } } : {}) })).json().ip as string;

describe('TRUST_PROXY=1', () => {
  it('believes the client address a private-network proxy forwards', async () => {
    expect(await ipOf('10.0.1.5', '203.0.113.7')).toBe('203.0.113.7');
    expect(await ipOf('::ffff:172.18.0.3', '203.0.113.7')).toBe('203.0.113.7');
  });

  it('trusts one hop only: an address the client put in the header itself is not believed', async () => {
    expect(await ipOf('10.0.1.5', '198.51.100.1, 203.0.113.7')).toBe('203.0.113.7');
  });

  it('a client reaching the server directly cannot forge its address', async () => {
    expect(await ipOf('198.51.100.9', '127.0.0.1')).toBe('198.51.100.9');
  });
});

describe('TRUST_PROXY as a list: a CDN in front of the reverse proxy', () => {
  // The private network (the reverse proxy, the dashboard) and one range of the CDN's addresses (198.18.0.0/15 stands in for it)
  let behindCdn: FastifyInstance;
  const seen = async (remoteAddress: string, forwarded: string) =>
    (await behindCdn.inject({ method: 'GET', url: '/__ip', remoteAddress, headers: { 'x-forwarded-for': forwarded } })).json().ip as string;

  beforeAll(async () => {
    process.env['TRUST_PROXY'] = 'uniquelocal, 198.18.0.0/15';
    behindCdn = await createServer({ logger: false, rateLimitMax: 0 });
    behindCdn.get('/__ip', { config: { access: 'public' } }, async (request) => ({ ip: request.ip }));
    await behindCdn.ready();
    process.env['TRUST_PROXY'] = '1';
  });
  afterAll(async () => {
    await behindCdn.close();
  });

  it('believes the visitor\'s address the CDN forwards, through both proxies', async () => {
    // visitor → CDN (198.18.4.9) → reverse proxy (10.0.1.5) → server
    expect(await seen('10.0.1.5', '203.0.113.7, 198.18.4.9')).toBe('203.0.113.7');
    // and one hop more: the dashboard (10.0.2.8) passing the reverse proxy's header on
    expect(await seen('10.0.2.8', '203.0.113.7, 198.18.4.9')).toBe('203.0.113.7');
  });

  it('with a hop count instead, every visitor would be the CDN: the reason to list it', async () => {
    expect(await ipOf('10.0.1.5', '203.0.113.7, 198.18.4.9')).toBe('198.18.4.9');
  });

  it('a client that reaches the reverse proxy without the CDN cannot pass for someone else', async () => {
    // It sends a forged chain; the reverse proxy adds the address it really came from, which is nobody trusted
    expect(await seen('10.0.1.5', '203.0.113.7, 198.18.4.9, 198.51.100.9')).toBe('198.51.100.9');
    // Nor can it by naming a private address or the CDN as where it came from
    expect(await seen('10.0.1.5', '10.9.9.9, 198.51.100.9')).toBe('198.51.100.9');
  });

  it('what a visitor wrote in the header before the CDN is not believed', async () => {
    // The CDN appends the visitor's real address after whatever the visitor sent
    expect(await seen('10.0.1.5', '192.0.2.1, 203.0.113.7, 198.18.4.9')).toBe('203.0.113.7');
  });
});

describe('parseTrustProxy', () => {
  it('reads off, a hop count, or proxy addresses; refuses "true"', () => {
    expect(parseTrustProxy(undefined)).toBe(false);
    expect(parseTrustProxy('0')).toBe(false);
    expect(parseTrustProxy('10.0.0.0/8, 192.168.1.1')).toEqual(['10.0.0.0/8', '192.168.1.1']);
    expect(typeof parseTrustProxy('2')).toBe('function');
    expect(() => parseTrustProxy('true')).toThrow(/spoof/);
  });

  it('knows private addresses', () => {
    for (const a of ['10.1.2.3', '172.31.255.1', '192.168.0.1', '127.0.0.1', '::1', 'fd00::1', '::ffff:10.0.0.1']) expect(isPrivateAddress(a), a).toBe(true);
    for (const a of ['8.8.8.8', '172.32.0.1', '203.0.113.7', '2001:db8::1', 'not-an-ip']) expect(isPrivateAddress(a), a).toBe(false);
  });
});
