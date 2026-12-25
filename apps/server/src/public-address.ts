/** Where this server is reached from outside. */

import type { FastifyRequest } from 'fastify';
import { configuredDashboard } from './dashboard-links.js';
import { allowedOrigins } from './origins.js';

/** `PUBLIC_URL`, or the address the request came to. */
export const publicAddress = (request: FastifyRequest): string => process.env['PUBLIC_URL']?.replace(/\/+$/, '') || `${request.protocol}://${request.host}`;

const originOf = (address: string | undefined): string | undefined => (address && URL.canParse(address) ? new URL(address).origin : undefined);

const isThisComputer = (origin: string): boolean => /^https?:\/\/(?:localhost|127(?:\.\d+){3}|\[::1\])(?::\d+)?$/.test(origin);

/**
 * Whether an address is this server's: its own (`PUBLIC_URL`), its
 * dashboard's, which passes on what is for agents, or, where none of those is
 * of the network, one of this computer. What a request says of where it was
 * sent is somebody's word: it is held to this wherever something is given for
 * the address.
 */
export function isOwnAddress(origin: string): boolean {
  const listed = allowedOrigins();
  const known = [process.env['PUBLIC_URL'], configuredDashboard(), ...(listed === true ? [] : listed)].flatMap((address) => originOf(address) ?? []);
  // On a server that others reach, "this computer" is whoever asks's own, and any program on it could say it is this one
  return known.includes(origin) || (isThisComputer(origin) && known.every(isThisComputer));
}

/** The first of what one or several proxies wrote. */
function forwarded(request: FastifyRequest, name: 'host' | 'proto'): string | undefined {
  const value = request.headers[`x-forwarded-${name}`];
  return (Array.isArray(value) ? value[0] : value)?.split(',')[0]?.trim() || undefined;
}

/**
 * The address of this server that somebody used to get here, through the
 * dashboard or straight; null when it is none that is known to be this
 * server's.
 */
export function addressAsked(request: FastifyRequest): string | null {
  const host = forwarded(request, 'host');
  const said = [...(host ? [`${forwarded(request, 'proto') ?? request.protocol}://${host}`] : []), `${request.protocol}://${request.host}`];
  return said.map(originOf).find((origin) => origin !== undefined && isOwnAddress(origin)) ?? null;
}
