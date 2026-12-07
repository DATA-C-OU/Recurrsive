import { describe, it, expect, afterEach, beforeAll, afterAll } from 'vitest';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { assertPublicUrl, isPublicAddress, safeFetch, OutboundBlockedError } from '../security/outbound.js';

const saved = { ...process.env };
afterEach(() => {
  process.env = { ...saved };
});

describe('isPublicAddress', () => {
  it.each([
    ['127.0.0.1', false], ['10.1.2.3', false], ['172.20.0.1', false], ['192.168.1.1', false], ['169.254.169.254', false],
    ['100.64.0.1', false], ['0.0.0.0', false], ['::1', false], ['fd00::1', false], ['fe80::1', false], ['::ffff:127.0.0.1', false],
    ['::ffff:10.0.0.1', false], ['8.8.8.8', true], ['1.1.1.1', true], ['2606:4700:4700::1111', true], ['not-an-ip', false],
  ])('%s → %s', (ip, expected) => {
    expect(isPublicAddress(ip)).toBe(expected);
  });
});

describe('assertPublicUrl', () => {
  it.each([
    'http://127.0.0.1/hook',
    'http://localhost:3000/',
    'http://169.254.169.254/latest/meta-data/',
    'http://2130706433/',            // 127.0.0.1 as a decimal integer
    'http://[::ffff:7f00:1]/',       // IPv4-mapped loopback
    'http://0x7f.0.0.1/',            // hex octet
    'file:///etc/passwd',
    'gopher://example.com/',
  ])('rejects %s', async (url) => {
    await expect(assertPublicUrl(url)).rejects.toBeInstanceOf(OutboundBlockedError);
  });

  it('accepts public literal addresses', async () => {
    await expect(assertPublicUrl('https://1.1.1.1/hook')).resolves.toBeInstanceOf(URL);
  });

  it('requires https in production unless explicitly allowed', async () => {
    process.env['NODE_ENV'] = 'production';
    await expect(assertPublicUrl('http://1.1.1.1/')).rejects.toThrow(/Only https/);
    process.env['OUTBOUND_ALLOW_HTTP'] = 'true';
    await expect(assertPublicUrl('http://1.1.1.1/')).resolves.toBeInstanceOf(URL);
  });

  it('rejects credentials unless allowed (git clones)', async () => {
    await expect(assertPublicUrl('https://user:token@1.1.1.1/repo.git')).rejects.toThrow(/Credentials/);
    await expect(assertPublicUrl('https://user:token@1.1.1.1/repo.git', { allowCredentials: true })).resolves.toBeInstanceOf(URL);
  });

  it('honours the explicit allow-list and private opt-in', async () => {
    process.env['OUTBOUND_ALLOWED_HOSTS'] = 'localhost';
    await expect(assertPublicUrl('http://localhost/')).resolves.toBeInstanceOf(URL);
    delete process.env['OUTBOUND_ALLOWED_HOSTS'];
    process.env['OUTBOUND_ALLOW_PRIVATE'] = 'true';
    await expect(assertPublicUrl('http://10.0.0.1/')).resolves.toBeInstanceOf(URL);
  });
});

describe('safeFetch', () => {
  let server: Server;
  let port: number;
  beforeAll(async () => {
    server = createServer((req, res) => {
      if (req.url === '/redirect') {
        res.writeHead(302, { location: 'http://169.254.169.254/' });
        res.end();
        return;
      }
      res.end('internal');
    });
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', () => r()));
    port = (server.address() as AddressInfo).port;
  });
  afterAll(() => new Promise<void>((r) => server.close(() => r())));

  it('refuses to connect to a loopback service', async () => {
    await expect(safeFetch(`http://127.0.0.1:${port}/`)).rejects.toBeInstanceOf(OutboundBlockedError);
  });

  it('does not follow redirects when the host is allowed', async () => {
    process.env['OUTBOUND_ALLOWED_HOSTS'] = '127.0.0.1';
    const res = await safeFetch(`http://127.0.0.1:${port}/redirect`);
    expect(res.status).toBe(302);
  });
});
