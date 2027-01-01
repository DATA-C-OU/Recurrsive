/**
 * @module server/security/outbound
 *
 * Guard for server-side requests to user-supplied URLs (webhooks,
 * git clones). Prevents SSRF against loopback,
 * private networks, link-local/cloud-metadata and other reserved ranges:
 *
 * - only http(s) URLs (https only in production unless OUTBOUND_ALLOW_HTTP=true);
 * - every resolved address is checked, at connect time (so DNS rebinding
 *   between validation and connection does not help);
 * - redirects are not followed.
 *
 * Self-hosted deployments that must reach internal hosts can opt in with
 * OUTBOUND_ALLOW_PRIVATE=true or allow specific hosts with
 * OUTBOUND_ALLOWED_HOSTS=git.internal,hooks.internal.
 */

import { BlockList, isIP } from 'node:net';
import { lookup } from 'node:dns/promises';
import { lookup as lookupCb } from 'node:dns';
import type { LookupFunction } from 'node:net';
import { Agent, fetch as undiciFetch } from 'undici';
import type { RequestInit, Response } from 'undici';

export class OutboundBlockedError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'OutboundBlockedError';
  }
}

// Separate lists: Node's BlockList matches IPv4 addresses against IPv4-mapped
// IPv6 rules, which would make ::ffff:0:0/96 block every IPv4 address.
const blockedV4 = new BlockList();
const blockedV6 = new BlockList();
for (const [net, prefix] of [
  ['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16], ['172.16.0.0', 12],
  ['192.0.0.0', 24], ['192.0.2.0', 24], ['192.88.99.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15], ['198.51.100.0', 24],
  ['203.0.113.0', 24], ['224.0.0.0', 4], ['240.0.0.0', 4],
] as const) blockedV4.addSubnet(net, prefix, 'ipv4');
for (const [net, prefix] of [
  ['::', 128], ['::1', 128], ['64:ff9b::', 96], ['100::', 64], ['2001:db8::', 32], ['fc00::', 7], ['fe80::', 10], ['ff00::', 8],
] as const) blockedV6.addSubnet(net, prefix, 'ipv6');

/** True when `address` is a public unicast IP. IPv4-mapped IPv6 is checked as IPv4. */
export function isPublicAddress(address: string): boolean {
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(address);
  if (mapped) return isPublicAddress(mapped[1]!);
  const family = isIP(address);
  if (family === 0) return false;
  if (family === 4) return !blockedV4.check(address, 'ipv4');
  // any other IPv4-mapped/compatible form (e.g. ::ffff:7f00:1) is not a public unicast address
  if (/^::ffff:/i.test(address) || /^::[0-9a-f]{1,4}:[0-9a-f]{1,4}$/i.test(address)) return false;
  return !blockedV6.check(address, 'ipv6');
}

function allowPrivate(): boolean {
  return process.env['OUTBOUND_ALLOW_PRIVATE'] === 'true';
}

function allowedHosts(): Set<string> {
  return new Set((process.env['OUTBOUND_ALLOWED_HOSTS'] ?? '').split(',').map((h) => h.trim().toLowerCase()).filter(Boolean));
}

function hostExempt(host: string): boolean {
  return allowPrivate() || allowedHosts().has(host.toLowerCase());
}

/**
 * Validate a user-supplied URL for server-side use. Resolves the host and
 * rejects it if any address is non-public. Returns the parsed URL.
 */
export async function assertPublicUrl(raw: string, options: { allowCredentials?: boolean } = {}): Promise<URL> {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new OutboundBlockedError('Not a valid URL');
  }
  const httpAllowed = process.env['NODE_ENV'] !== 'production' || process.env['OUTBOUND_ALLOW_HTTP'] === 'true';
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && httpAllowed)) {
    throw new OutboundBlockedError(httpAllowed ? 'Only http(s) URLs are allowed' : 'Only https URLs are allowed');
  }
  if ((url.username || url.password) && !options.allowCredentials) {
    throw new OutboundBlockedError('Credentials in the URL are not allowed');
  }
  const host = url.hostname.replace(/^\[|\]$/g, '');
  if (hostExempt(host)) return url;
  const addresses = isIP(host) ? [host] : (await lookup(host, { all: true, verbatim: true }).catch(() => [])).map((a) => a.address);
  if (addresses.length === 0) throw new OutboundBlockedError(`Host "${host}" does not resolve`);
  const bad = addresses.filter((a) => !isPublicAddress(a));
  if (bad.length > 0) {
    throw new OutboundBlockedError(`Host "${host}" resolves to a non-public address (${bad[0]}); set OUTBOUND_ALLOWED_HOSTS to allow it`);
  }
  return url;
}

/** DNS lookup that refuses non-public answers (applied when each connection opens). */
const guardedLookup: LookupFunction = (hostname, options, callback) => {
  lookupCb(hostname, { ...options, all: true }, (err, addresses) => {
    if (err) return callback(err, '', 4);
    const list = addresses as unknown as Array<{ address: string; family: number }>;
    if (!hostExempt(hostname)) {
      const bad = list.find((a) => !isPublicAddress(a.address));
      if (bad) return callback(new OutboundBlockedError(`Blocked connection to non-public address ${bad.address}`), '', 4);
    }
    if ((options as { all?: boolean }).all) return (callback as unknown as (e: null, a: typeof list) => void)(null, list);
    const first = list[0]!;
    return callback(null, first.address, first.family);
  });
};

const guardedAgent = new Agent({ connect: { lookup: guardedLookup } });

/**
 * fetch() for user-supplied URLs: validates the URL, pins the connection to
 * public addresses and does not follow redirects (a 3xx is returned as is).
 */
export async function safeFetch(raw: string, init: RequestInit = {}): Promise<Response> {
  await assertPublicUrl(raw);
  return undiciFetch(raw, { ...init, redirect: 'manual', dispatcher: guardedAgent });
}

/** {@link safeFetch} for a library that takes a `fetch` of the platform's: one and the same, by the two names their types have. */
export const guardedFetch: typeof fetch = async (input, init) =>
  (await safeFetch(input instanceof Request ? input.url : String(input), init as unknown as RequestInit)) as unknown as Awaited<ReturnType<typeof fetch>>;
