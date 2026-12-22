/**
 * Routes named by where their files are: Next.js, Nuxt, Astro, Remix, React
 * Router, SvelteKit and SolidStart, each read from a repository on disk and
 * analyzed whole. The
 * place gives the URL, what the file exports gives the methods, and where
 * an application lists its routes in `app/routes.ts` the list names the URL.
 * Then what the rule about unchecked input says of them.
 */

import { afterAll, describe, expect, it } from 'vitest';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import type { EndpointFact } from '@recurrsive/core';
import { analyzeProject } from '../index.js';
import type { AnalysisRun } from '../index.js';

const roots: string[] = [];
afterAll(async () => { await Promise.all(roots.map((root) => rm(root, { recursive: true, force: true }))); });

async function analyzed(files: Record<string, string>): Promise<AnalysisRun> {
  const root = await mkdtemp(join(tmpdir(), 'recurrsive-placed-'));
  roots.push(root);
  for (const [path, content] of Object.entries(files)) {
    await mkdir(dirname(join(root, path)), { recursive: true });
    await writeFile(join(root, path), content);
  }
  return analyzeProject(root, { gitHistory: false });
}

const lines = (...text: string[]): string => `${text.join('\n')}\n`;
const manifest = (dependencies: Record<string, string>): string => JSON.stringify({ name: 'shop', private: true, dependencies });
const routes = (run: AnalysisRun): string[] => run.facts.endpoints.map((e) => `${e.method} ${e.path}`).sort();
const route = (run: AnalysisRun, method: string, path: string): EndpointFact => {
  const found = run.facts.endpoints.filter((e) => e.method === method && e.path === path);
  expect(found, `${method} ${path} among ${routes(run).join(', ')}`).toHaveLength(1);
  return found[0]!;
};
/** What each finding of the rule about unchecked input says, without the paragraph on why it matters. */
const unchecked = (run: AnalysisRun): string[] => run.findings
  .filter((f) => f.metadata?.['rule_id'] === 'api.mutating-endpoint-without-validation')
  .map((f) => f.description.split('\n\n')[0]!);

const LOADER = lines('export async function loader() {', '  return new Response(null);', '}');

describe('Next.js routes', () => {
  it('are named by the folders under app, without its groups and slots, and by pages/api', async () => {
    const run = await analyzed({
      'package.json': manifest({ next: '^15.0.0' }),
      'app/(shop)/api/orders/[id]/route.ts': lines(
        'export async function GET() { return Response.json({}); }',
        'async function create(request: Request) { return Response.json(await request.json()); }',
        'export const POST = create;',
      ),
      'app/@modal/api/preview/route.ts': 'export function GET() { return new Response(null); }\n',
      'app/_lib/route.ts': 'export function GET() { return new Response(null); }\n',
      'app/api/auth/[...all]/route.ts': "export { GET, POST } from '../../../../lib/auth';\n",
      'lib/auth.ts': lines('export function GET() { return new Response(null); }', 'export function POST() { return new Response(null); }'),
      'pages/api/hooks/index.ts': 'export default function handler(req: unknown, res: { end(): void }) { res.end(); }\n',
    });
    expect(routes(run)).toEqual([
      'ALL /api/hooks',
      'GET /api/auth/[...all]', 'GET /api/orders/[id]', 'GET /api/preview',
      'POST /api/auth/[...all]', 'POST /api/orders/[id]',
    ]);
    // An export that names a function of the file is that function; one passed on from another module is read there
    expect(route(run, 'POST', '/api/orders/[id]')).toMatchObject({ framework: 'nextjs', handler: 'app/(shop)/api/orders/[id]/route.ts#create', readsBody: 'present' });
    expect(route(run, 'POST', '/api/auth/[...all]')).toMatchObject({ handler: 'lib/auth.ts#POST', handlerLoc: { file: 'lib/auth.ts', line: 2 } });
    expect(route(run, 'ALL', '/api/hooks')).toMatchObject({ handler: 'pages/api/hooks/index.ts#handler' });
  });

  it('are read from the package the file is in, whatever the directories above it are called', async () => {
    const run = await analyzed({
      'app/web/package.json': manifest({ next: '^15.0.0' }),
      'app/web/app/api/ping/route.ts': 'export function GET() { return new Response(null); }\n',
    });
    expect(routes(run)).toEqual(['GET /api/ping']);
  });
});

describe("Nuxt's server routes", () => {
  it('are named by their place under server/api and server/routes, and by the method their name ends with', async () => {
    const handler = "export default defineEventHandler(() => 'ok');\n";
    const run = await analyzed({
      'package.json': manifest({ nuxt: '^4.0.0' }),
      'server/api/orders/index.get.ts': handler,
      'server/api/orders/[id].delete.ts': handler,
      'server/api/(admin)/users.get.dev.ts': handler,
      'server/api/files/[...path].ts': 'export default eventHandler((event) => event.path);\n',
      'server/routes/sitemap.xml.ts': 'export default (event: unknown) => String(event);\n',
      'layers/chat/server/api/chats.post.ts': 'export default defineCachedEventHandler(async (event) => event);\n',
      // None of these is a route: a WebSocket, a test, a type file, a module's own runtime, and a router that is not h3's
      'server/api/live.ws.ts': handler,
      'server/api/orders/index.get.test.ts': handler,
      'server/api/types.d.ts': 'export default interface Order { id: string }\n',
      'modules/feed/runtime/server/routes/feed.get.ts': handler,
      'server/routes/legacy.js': lines("import { Router } from 'express';", 'const router = Router();', "router.get('/old', (req, res) => res.end());", 'export default router;'),
    });
    expect(routes(run)).toEqual([
      'ALL /api/files/[...path]', 'ALL /sitemap.xml',
      'DELETE /api/orders/[id]', 'GET /api/orders', 'GET /api/users', 'GET /old', 'POST /api/chats',
    ]);
    expect(route(run, 'GET', '/api/orders')).toMatchObject({ framework: 'nuxt', loc: { file: 'server/api/orders/index.get.ts', line: 1 } });
    expect(route(run, 'GET', '/old')).toMatchObject({ framework: 'express' });
  });

  it('are reported when they take a body they do not check, with what Nuxt gives to check it', async () => {
    const run = await analyzed({
      'package.json': manifest({ nuxt: '^4.0.0' }),
      'server/api/orders.post.ts': lines('export default defineEventHandler(async (event) => {', '  const order = await readBody(event);', '  return db.insert(order);', '});', 'declare const db: { insert(x: unknown): unknown };'),
      'server/api/returns.post.ts': lines('export default defineEventHandler(async (event) => {', '  const made = await readValidatedBody(event, Return.parse);', '  return db.insert(made);', '});', 'declare const db: { insert(x: unknown): unknown }, Return: { parse(x: unknown): unknown };'),
    });
    expect(route(run, 'POST', '/api/orders')).toMatchObject({ readsBody: 'present', hasValidation: false, handler: 'server/api/orders.post.ts#<module>.<anonymous@1>' });
    expect(route(run, 'POST', '/api/returns')).toMatchObject({ readsBody: 'present', hasValidation: true });
    expect(unchecked(run)).toEqual(['1 write endpoint in server/api/orders.post.ts has no visible validation: POST /api/orders.']);
    const [finding] = run.findings.filter((f) => f.metadata?.['rule_id'] === 'api.mutating-endpoint-without-validation');
    expect(finding!.suggested_fix).toContain('in Nuxt, `readValidatedBody` with a schema\'s check in place of `readBody`');
  });
});

describe("Astro's endpoints", () => {
  it('are the modules under src/pages that export a function named for a method', async () => {
    const run = await analyzed({
      'package.json': manifest({ astro: '^5.0.0' }),
      'src/pages/api/orders.ts': lines(
        "import type { APIRoute } from 'astro';",
        'export const GET: APIRoute = () => new Response(null);',
        'export async function POST({ request }: { request: Request }) {',
        '  const order = await request.json();',
        '  return Response.json(await save(order));',
        '}',
        'declare function save(x: unknown): Promise<unknown>;',
      ),
      'src/pages/api/[id].json.ts': 'export const ALL = () => new Response(null);\n',
      'src/pages/feed.xml.ts': 'export function GET() { return new Response(null); }\n',
      'src/pages/blog/index.ts': 'export function GET() { return new Response(null); }\n',
      // Not routed: a name that starts with `_`, and a module that exports no method
      'src/pages/_drafts/list.ts': 'export function GET() { return new Response(null); }\n',
      'src/pages/api/shared.ts': 'export function total() { return 0; }\n',
    });
    expect(routes(run)).toEqual(['ALL /api/[id].json', 'GET /api/orders', 'GET /blog', 'GET /feed.xml', 'POST /api/orders']);
    expect(route(run, 'POST', '/api/orders')).toMatchObject({ framework: 'astro', readsBody: 'present', hasValidation: false });
    expect(unchecked(run)).toEqual(['1 write endpoint in src/pages/api/orders.ts has no visible validation: POST /api/orders.']);
  });
});

describe('Remix routes', () => {
  // Each file name the framework's documentation gives, with the URL it says the name makes
  const NAMED: Record<string, string> = {
    '_index.tsx': '/',
    'about.tsx': '/about',
    'concerts.trending.tsx': '/concerts/trending',
    'concerts.$city.tsx': '/concerts/:city',
    'concerts_.mine.tsx': '/concerts/mine',
    '_auth.login.tsx': '/login',
    '($lang).categories.tsx': '/:lang?/categories',
    'files.$.tsx': '/files/*',
    'sitemap[.]xml.tsx': '/sitemap.xml',
    'weird-url.[_index].tsx': '/weird-url/_index',
    'dolla-bills-[$].tsx': '/dolla-bills-$',
    '[[so-weird]].tsx': '/[so-weird]',
    'reports.$id[.pdf].ts': '/reports/:id.pdf',
    'app.projects/route.tsx': '/app/projects',
    // The conventions that keep routes in folders: an index, a trailing `+`, a layout's own file
    'admin/cache/index.tsx': '/admin/cache',
    '_marketing+/pricing.tsx': '/pricing',
    'settings/profile/_layout.tsx': '/settings/profile',
    'users/$username/notes/$noteId_.edit.tsx': '/users/:username/notes/:noteId/edit',
  };

  it('are named by their file under app/routes, as each convention in use writes a URL', async () => {
    const run = await analyzed({
      'package.json': manifest({ '@remix-run/node': '^2.15.0', '@remix-run/react': '^2.15.0' }),
      ...Object.fromEntries(Object.keys(NAMED).map((name) => [`app/routes/${name}`, LOADER])),
      // No route of its own: a pathless layout, what a folder keeps beside its route, a server-only module, what starts with `+`
      'app/routes/_auth.tsx': LOADER,
      'app/routes/app.projects/queries.server.ts': LOADER,
      'app/routes/users/+shared/editor.tsx': LOADER,
    });
    const urlOf = Object.fromEntries(run.facts.endpoints.map((e) => [e.loc.file.replace('app/routes/', ''), e.path]));
    expect(urlOf).toEqual(NAMED);
    expect(run.facts.endpoints.every((e) => e.framework === 'remix' && e.method === 'GET')).toBe(true);
  });

  it('answer GET with the loader and every other method with the action, read where it is written', async () => {
    const run = await analyzed({
      'package.json': manifest({ '@remix-run/node': '^2.15.0' }),
      'app/routes/notes.new.tsx': lines(
        'export async function loader() { return null; }',
        'export async function action({ request }: { request: Request }) {',
        '  const form = await request.formData();',
        "  return createNote({ title: form.get('title'), body: form.get('body') });",
        '}',
        'declare function createNote(note: unknown): Promise<unknown>;',
      ),
      'app/routes/notes.$noteId_.edit.tsx': "export { action } from './editor.server';\n",
      'app/routes/editor.server.ts': lines(
        'export async function action({ request }: { request: Request }) {',
        '  const form = await request.formData();',
        '  const submission = parseWithZod(form, { schema: Note });',
        '  return save(submission);',
        '}',
        'declare function parseWithZod(form: FormData, options: unknown): unknown; declare function save(x: unknown): unknown; declare const Note: unknown;',
      ),
    });
    expect(routes(run)).toEqual(['ALL /notes/:noteId/edit', 'ALL /notes/new', 'GET /notes/new']);
    expect(route(run, 'ALL', '/notes/new')).toMatchObject({ handler: 'app/routes/notes.new.tsx#action', readsBody: 'present', hasValidation: false });
    expect(route(run, 'ALL', '/notes/:noteId/edit')).toMatchObject({
      loc: { file: 'app/routes/notes.$noteId_.edit.tsx', line: 1 },
      handler: 'app/routes/editor.server.ts#action', handlerLoc: { file: 'app/routes/editor.server.ts', line: 1 },
      readsBody: 'present', hasValidation: true,
    });
    expect(unchecked(run)).toEqual(['1 write endpoint in app/routes/notes.new.tsx has no visible validation: /notes/new (any method).']);
  });
});

describe("React Router's routes", () => {
  const ACTION = lines('export async function loader() { return null; }', 'export async function action() { return null; }');

  it('are the ones app/routes.ts lists, a child under its parent, and no other module', async () => {
    const run = await analyzed({
      'package.json': manifest({ 'react-router': '^7.1.0', '@react-router/dev': '^7.1.0' }),
      'app/routes.ts': lines(
        "import { type RouteConfig, index, layout, prefix, route } from '@react-router/dev/routes';",
        'export default [',
        "  index('routes/home.tsx'),",
        "  route('about-us', './routes/about.tsx'),",
        "  layout('./auth/layout.tsx', [route('login', './auth/login.tsx')]),",
        "  ...prefix('concerts', [index('./concerts/home.tsx'), route(':city', './concerts/city.tsx')]),",
        "  route('dashboard', './dashboard.tsx', [route('settings', './settings.tsx')]),",
        '] satisfies RouteConfig;',
      ),
      'app/routes/home.tsx': LOADER,
      'app/routes/about.tsx': LOADER,
      'app/routes/unlisted.tsx': LOADER,
      'app/auth/layout.tsx': LOADER,
      'app/auth/login.tsx': ACTION,
      'app/concerts/home.tsx': LOADER,
      'app/concerts/city.tsx': LOADER,
      'app/dashboard.tsx': LOADER,
      'app/settings.tsx': LOADER,
    });
    expect(run.facts.frameworks).toContain('react-router');
    expect(routes(run)).toEqual(['ALL /login', 'GET /', 'GET /about-us', 'GET /concerts', 'GET /concerts/:city', 'GET /dashboard', 'GET /dashboard/settings', 'GET /login']);
    // The route is where the list names it; its handler is where the module writes it
    expect(route(run, 'GET', '/about-us')).toMatchObject({ framework: 'remix', loc: { file: 'app/routes.ts', line: 4 }, handlerLoc: { file: 'app/routes/about.tsx', line: 1 }, handler: 'app/routes/about.tsx#loader' });
  });

  it("are named by their files' places where the list reads them from there", async () => {
    const run = await analyzed({
      'package.json': manifest({ 'react-router': '^7.1.0', '@react-router/dev': '^7.1.0', '@react-router/fs-routes': '^7.1.0' }),
      'app/routes.ts': lines("import { type RouteConfig, route } from '@react-router/dev/routes';", "import { flatRoutes } from '@react-router/fs-routes';", "export default [route('health', './health.ts'), ...(await flatRoutes())] satisfies RouteConfig;"),
      'app/health.ts': LOADER,
      'app/routes/concerts.$city.tsx': LOADER,
    });
    expect(routes(run)).toEqual(['GET /concerts/:city', 'GET /health']);
  });
});

describe("SvelteKit's routes", () => {
  it('are the +server modules and the +page.server modules under src/routes, named by their folders', async () => {
    const run = await analyzed({
      'package.json': manifest({ '@sveltejs/kit': '^2.8.0' }),
      'src/routes/api/orders/+server.ts': lines(
        "import { json } from '@sveltejs/kit';",
        'export const GET = async () => json([]);',
        'export async function POST({ request }: { request: Request }) {',
        '  const order = await request.json();',
        '  return json(await save(order));',
        '}',
        'declare function save(x: unknown): Promise<unknown>;',
      ),
      'src/routes/(shop)/orders/[id=integer]/+server.ts': 'export const DELETE = () => new Response(null);\n',
      'src/routes/files/[...path]/+server.ts': 'export const fallback = () => new Response(null);\n',
      'src/routes/login/+page.server.ts': lines(
        'export function load() { return {}; }',
        'export const actions = {',
        '  default: async ({ request }: { request: Request }) => {',
        '    const form = await request.formData();',
        "    return signIn(form.get('email'), form.get('password'));",
        '  },',
        '};',
        'declare function signIn(...x: unknown[]): Promise<unknown>;',
      ),
      // No route of its own: a layout's load, a page's universal load, and a module beside a route, whatever it exports
      'src/routes/+layout.server.ts': 'export function load() { return {}; }\n',
      'src/routes/login/+page.ts': 'export function load() { return {}; }\n',
      'src/routes/api/orders/shared.ts': 'export function GET() { return 1; }\n',
      'src/lib/server/orders.ts': 'export function load() { return []; }\n',
    });
    expect(run.facts.frameworks).toContain('sveltekit');
    expect(routes(run)).toEqual(['ALL /files/[...path]', 'DELETE /orders/[id]', 'GET /api/orders', 'GET /login', 'POST /api/orders', 'POST /login']);
    expect(route(run, 'POST', '/login')).toMatchObject({ framework: 'sveltekit', readsBody: 'present', hasValidation: false });
    expect(run.facts.endpoints.every((e) => e.framework === 'sveltekit')).toBe(true);
    expect(unchecked(run)).toEqual([
      '1 write endpoint in src/routes/api/orders/+server.ts has no visible validation: POST /api/orders.',
      '1 write endpoint in src/routes/login/+page.server.ts has no visible validation: POST /login.',
    ]);
  });
});

describe("SolidStart's API routes", () => {
  it('are the modules under src/routes that export a function named for a method', async () => {
    const run = await analyzed({
      'package.json': manifest({ '@solidjs/start': '^1.1.0', 'solid-js': '^1.9.0' }),
      'src/routes/api/hello/[name].ts': 'export function GET() { return new Response(null); }\n',
      'src/routes/(admin)/users(details)/index.ts': lines('export function GET() { return new Response(null); }', 'export function DELETE() { return new Response(null); }'),
      'src/routes/[...404].tsx': 'export function GET() { return new Response(null, { status: 404 }); }\nexport default function NotFound() { return null; }\n',
      // No route: a page that exports no method, and a test beside the routes
      'src/routes/about.tsx': 'export default function About() { return null; }\n',
      'src/routes/api/hello/[name].test.ts': 'export function GET() { return new Response(null); }\n',
    });
    expect(run.facts.frameworks).toContain('solid-start');
    expect(routes(run)).toEqual(['DELETE /users', 'GET /[...404]', 'GET /api/hello/[name]', 'GET /users']);
    expect(run.facts.endpoints.every((e) => e.framework === 'solid-start')).toBe(true);
  });
});
