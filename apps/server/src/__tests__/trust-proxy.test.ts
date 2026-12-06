/**
 * Which client address the server believes, on the real server: with
 * TRUST_PROXY=1 a private-network proxy's X-Forwarded-For is believed for one
 * hop; a client reaching the server directly from a public address cannot
 * forge it (Fastify ≥ 5.12 trusts nothing for a bare hop count, which would
 * have put every client behind the proxy into one rate-limit bucket).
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
