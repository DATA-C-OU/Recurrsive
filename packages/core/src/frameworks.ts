/**
 * @module @recurrsive/core/frameworks
 *
 * The web frameworks an analysis names, and what it reads of each: whether
 * the routes registered with it are read. One table, as for the languages
 * (./languages.ts): a framework that is recognized and whose routes are not
 * read is said, never passed over. A rule about routes finds none in a
 * project that answers its requests through such a framework, which is not
 * a clean result.
 */

import { listed } from './utils/text.js';

/** A framework that answers HTTP requests, by the name an analysis gives it (`frameworks` in the facts). */
export interface WebFramework {
  id: string;
  /** As a person writes it. */
  name: string;
  /** Whether the routes registered with it are read into the facts (`endpoints`). */
  routes: 'read' | 'not_read';
}

export const WEB_FRAMEWORKS: readonly WebFramework[] = [
  { id: 'express', name: 'Express', routes: 'read' },
  { id: 'fastify', name: 'Fastify', routes: 'read' },
  { id: 'hono', name: 'Hono', routes: 'read' },
  { id: 'koa', name: 'Koa', routes: 'read' },
  { id: 'next', name: 'Next.js', routes: 'read' },
  { id: 'nestjs', name: 'NestJS', routes: 'read' },
  { id: 'flask', name: 'Flask', routes: 'read' },
  { id: 'fastapi', name: 'FastAPI', routes: 'read' },
  { id: 'django', name: 'Django', routes: 'read' },
  { id: 'nuxt', name: 'Nuxt', routes: 'read' },
  { id: 'astro', name: 'Astro', routes: 'read' },
  { id: 'remix', name: 'Remix', routes: 'read' },
  { id: 'react-router', name: 'React Router', routes: 'read' },
  { id: 'sveltekit', name: 'SvelteKit', routes: 'read' },
  { id: 'solid-start', name: 'SolidStart', routes: 'read' },
  { id: 'starlette', name: 'Starlette', routes: 'read' },
  { id: 'aiohttp', name: 'aiohttp', routes: 'read' },
  { id: 'tornado', name: 'Tornado', routes: 'read' },
  { id: 'falcon', name: 'Falcon', routes: 'read' },
  { id: 'net-http', name: 'net/http', routes: 'read' },
  { id: 'gin', name: 'Gin', routes: 'read' },
  { id: 'echo', name: 'Echo', routes: 'read' },
  { id: 'chi', name: 'chi', routes: 'read' },
  { id: 'fiber', name: 'Fiber', routes: 'read' },
  { id: 'gorilla-mux', name: 'gorilla/mux', routes: 'read' },
  { id: 'httprouter', name: 'HttpRouter', routes: 'read' },
  // Recognized; its routes are not read yet
  { id: 'pyramid', name: 'Pyramid', routes: 'not_read' },
];

const BY_ID: ReadonlyMap<string, WebFramework> = new Map(WEB_FRAMEWORKS.map((f) => [f.id, f]));

/** Of the frameworks a project uses, those that answer requests and whose routes are not read, by name. */
export function frameworksWithUnreadRoutes(frameworks: readonly string[]): string[] {
  return frameworks.flatMap((id) => (BY_ID.get(id)?.routes === 'not_read' ? [BY_ID.get(id)!.name] : [])).sort();
}

/** "Express, Fastify, … and FastAPI": the frameworks whose routes are read, as a sentence names them. */
export function frameworksWithRoutesRead(): string {
  return listed(WEB_FRAMEWORKS.filter((f) => f.routes === 'read').map((f) => f.name));
}

/** "Django and Nuxt" of framework names. */
export function namedFrameworks(names: readonly string[]): string {
  return listed(names);
}

/**
 * A route as a person reads it: `POST /orders`, and `/orders (any method)`
 * for one registered without naming a method (`ALL` in the facts: a Django
 * view no decorator restricts, a Next.js pages handler, a Remix action), and
 * with its version where the code gives it one (`GET /cats (version 2)`: two
 * versions of one path are two routes). One that adds nothing to its
 * router's path, which another file may give, says so. One way to name a
 * route, on every surface.
 */
export function routeName(route: { method: string; path: string; version?: string }): string {
  const path = route.path === '' ? "(its router's path)" : route.path;
  const name = route.method === 'ALL' ? `${path} (any method)` : `${route.method} ${path}`;
  return route.version ? `${name} (version ${route.version})` : name;
}
