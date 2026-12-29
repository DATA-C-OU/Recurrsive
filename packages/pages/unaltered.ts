/**
 * A page the product serves reaches the browser as it was written.
 *
 * Whatever stands between a server and a browser (a CDN, a proxy, an
 * accelerator) may rewrite the pages it passes on: add a script of its own,
 * compress or "optimize" the markup. A page refuses that with one directive
 * of `Cache-Control`, `no-transform` (RFC 9111, 5.2.2.6), which those that
 * rewrite pages honour.
 *
 * It matters most where a page is private. The dashboard lets a script run
 * only when it carries the page's nonce; a CDN that adds its analytics script
 * copies that nonce onto it, so the policy lets it run among the pages of
 * people signed in. Seen in production on 2026-12-25, on every page of the
 * dashboard and on the website's "no page here", while the pages that
 * already said `no-transform` were left alone.
 *
 * So every page says it, by the one place every answer of a process passes:
 * the moment its head is written. Whatever made the page (a route, the
 * framework's own "not found" or error page, a file) and whatever status it
 * has, an HTML answer leaves saying `no-transform`. So does one that says
 * that nothing changed (304): it has no type to be told by, and its headers
 * take the place of those that were kept with the page. The dashboard and the
 * website both start with it (`instrumentation.ts`); the API server says the
 * same of its own pages where it sets their caching.
 *
 * It is said here and nowhere before. The compression in the process itself
 * heeds the directive too: a header set by configuration, before it decides,
 * has every page go out whole (the website's did, 2026-12-25 to 29).
 */

import type { ServerResponse } from 'node:http';

/** The directive by which an answer refuses to be changed on its way. */
export const UNALTERED = 'no-transform';

/** A `Cache-Control` that says so: as it was when it already did, the directive added when it did not. */
export function unaltered(cacheControl: string | undefined): string {
  const said = (cacheControl ?? '').split(',').map((directive) => directive.trim()).filter(Boolean);
  return (said.some((directive) => directive.toLowerCase() === UNALTERED) ? said : [...said, UNALTERED]).join(', ');
}

/** Whether an answer is a page: HTML, whatever its status. */
function isPage(type: ReturnType<ServerResponse['getHeader']>): boolean {
  return /^text\/html\b/i.test(String(Array.isArray(type) ? type[0] : type ?? ''));
}

/** The headers handed to `writeHead` itself, as names and values: an object, a list of pairs, or names and values in turn. */
function handed(headers: unknown): Array<[string, string | number | readonly string[]]> {
  if (Array.isArray(headers)) {
    const pairs = headers.every((entry) => Array.isArray(entry)) ? headers : headers.flatMap((name, i) => (i % 2 === 0 ? [[name, headers[i + 1]]] : []));
    return pairs.map(([name, value]) => [String(name), value]);
  }
  return headers !== null && typeof headers === 'object' ? Object.entries(headers).flatMap(([name, value]) => (value === undefined ? [] : [[name, value]])) : [];
}

type WriteHead = (this: ServerResponse, ...head: unknown[]) => ServerResponse;

/**
 * From now on, every page this process answers with says `no-transform`.
 * Given the class the process's answers are made of (`http.ServerResponse`);
 * returns what takes it back, for a test.
 */
export function keepPagesUnaltered(Response: { prototype: ServerResponse }): () => void {
  const writeHead = Response.prototype.writeHead as WriteHead;
  const whole: WriteHead = function (...head) {
    // Headers handed over here are set first, as Node itself sets them: the page is judged by all it says
    const last = head.at(-1);
    const given = typeof last === 'object' && last !== null ? last : undefined;
    for (const [name, value] of handed(given)) this.setHeader(name, value);
    const status = typeof head[0] === 'number' ? head[0] : this.statusCode;
    if (status === 304 || isPage(this.getHeader('content-type'))) this.setHeader('Cache-Control', unaltered(String(this.getHeader('cache-control') ?? '')));
    return writeHead.apply(this, given === undefined ? head : head.slice(0, -1));
  };
  Response.prototype.writeHead = whole as ServerResponse['writeHead'];
  return () => {
    Response.prototype.writeHead = writeHead as ServerResponse['writeHead'];
  };
}
