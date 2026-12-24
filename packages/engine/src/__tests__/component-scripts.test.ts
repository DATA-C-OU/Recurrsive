/**
 * Vue, Svelte and Astro components: their script is read at its place in the
 * file, what it imports is joined, and each rule knows where its code runs.
 */

import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { parsedLanguageNames } from '@recurrsive/core';
import { analyzeProject, describeCoverage } from '../index.js';

let root: string;
beforeEach(async () => { root = await mkdtemp(join(tmpdir(), 'recurrsive-components-')); });
afterEach(async () => { await rm(root, { recursive: true, force: true }); });

async function analyzed(files: Record<string, string>) {
  for (const [path, content] of Object.entries(files)) {
    await mkdir(join(root, dirname(path)), { recursive: true });
    await writeFile(join(root, path), content);
  }
  const run = await analyzeProject(root);
  const said = (rule: string): Array<{ severity: string; says: string; lines: number[] }> => run.findings
    .filter((f) => f.metadata?.['rule_id'] === rule)
    .map((f) => ({ severity: f.severity, says: f.description.split('\n')[0]!, lines: f.locations.map((l) => l.start_line) }))
    .sort((a, b) => a.says.localeCompare(b.says));
  return { run, said };
}

const TIMEOUT = 'reliability.http-call-without-timeout';
const manifest = (deps: Record<string, string>, dev: Record<string, string> = {}): string => JSON.stringify({ name: 'app', private: true, dependencies: deps, devDependencies: dev });

describe('a component\'s script', () => {
  it('is read at its lines, joins what it imports, and is the browser\'s', async () => {
    const { run, said } = await analyzed({
      'package.json': manifest({ nuxt: '4.0.0', vue: '3.5.0' }),
      'app/components/Save.vue': [
        '<template>',
        '  <button @click="save">Save</button>',
        '</template>',
        '',
        '<script setup lang="ts">',
        "import { label } from '../lib/label';",
        'async function save() {',
        "  await fetch('https://api.example.com/save', { method: 'POST', body: label('x') });",
        '}',
        '</script>',
        '',
      ].join('\n'),
      'app/lib/label.ts': 'export function label(name: string) { return name.toUpperCase(); }\nexport function unused() { return 1; }\n',
      'server/api/ping.get.ts': "export default defineEventHandler(async () => (await fetch('https://status.example.com/ping')).status);\n",
    });
    // The component's import is joined to the module
    expect(run.facts.imports.find((i) => i.file === 'app/components/Save.vue')?.resolved).toBe('app/lib/label.ts');
    // Nuxt imports names by itself: nothing is said to be unused, and the rule says of which files it could not know
    expect(said('architecture.unused-export')).toEqual([]);
    expect(run.coverage.notAssessed?.find((n) => n.ruleId === 'architecture.unused-export')).toEqual({
      ruleId: 'architecture.unused-export', files: ['app/lib/label.ts', 'server/api/ping.get.ts'],
      reason: 'their package is built with a tool that imports names by itself (Nuxt, unplugin-auto-import), so an export that no import names may be in use',
    });
    // The call in the component is on the line a person opens, and is the browser's; the route's is the server's
    expect(said(TIMEOUT)).toEqual([
      { severity: 'low', says: '1 outbound call in app/components/Save.vue has no timeout (https://api.example.com/save).', lines: [8] },
      { severity: 'medium', says: '1 outbound call in server/api/ping.get.ts has no timeout (https://status.example.com/ping).', lines: [1] },
    ]);
    // Read, counted by its code alone, and said to hold markup no rule read
    const component = run.facts.files.find((f) => f.path === 'app/components/Save.vue')!;
    expect(component).toMatchObject({ parsed: true, codeLines: [{ first: 5, last: 10, side: 'client' }] });
    const whole = (path: string): number => run.facts.files.find((f) => f.path === path)!.lines;
    expect(run.coverage.productLines).toBe(6 + whole('app/lib/label.ts') + whole('server/api/ping.get.ts'));
    expect(whole('app/components/Save.vue')).toBeGreaterThan(6);
    expect(run.coverage.notAssessed?.filter((n) => n.ruleId.startsWith('ux.'))).toEqual(
      ['ux.anchor-without-href', 'ux.click-handler-not-keyboard-accessible', 'ux.image-without-alt'].map((ruleId) => ({
        ruleId, files: ['app/components/Save.vue'], reason: 'the markup of a Vue, Svelte or Astro component is not read, only its script',
      })),
    );
    expect(describeCoverage(run.coverage)).toContain('ux.anchor-without-href, ux.click-handler-not-keyboard-accessible, ux.image-without-alt could not judge 1 file: the markup of a Vue, Svelte or Astro component is not read, only its script');
  });

  it('is the server\'s in an Astro component\'s frontmatter and the browser\'s in its script elements', async () => {
    const page = (front: string, script: string): string => `---\n${front}\n---\n<main>Hello</main>\n${script ? `<script>\n${script}\n</script>\n` : ''}`;
    const { run, said } = await analyzed({
      'package.json': manifest({ astro: '5.0.0' }),
      'src/pages/index.astro': page("const news = await fetch('https://cms.example.com/news').then((r) => r.json());", ''),
      'src/pages/login.astro': page("const title = 'Sign in';", "document.querySelector('form')?.addEventListener('submit', () => fetch('/api/session', { method: 'POST' }));"),
      'src/pages/both.astro': page("const a = await fetch('https://cms.example.com/a');", "fetch('/api/seen');"),
      'src/pages/api/session.ts': 'export async function POST() { return new Response(null, { status: 204 }); }\n',
    });
    expect(said(TIMEOUT)).toEqual([
      { severity: 'medium', says: '1 outbound call in src/pages/index.astro has no timeout (https://cms.example.com/news).', lines: [2] },
      { severity: 'low', says: '1 outbound call in src/pages/login.astro has no timeout (/api/session).', lines: [6] },
      // One call of the file is the server's: the finding is not the browser's alone
      { severity: 'medium', says: '2 outbound calls in src/pages/both.astro have no timeout (https://cms.example.com/a, /api/seen).', lines: [2, 6] },
    ]);
    expect(run.facts.files.find((f) => f.path === 'src/pages/login.astro')?.codeLines).toEqual([{ first: 2, last: 3, side: 'server' }, { first: 5, last: 7, side: 'client' }]);
    expect(run.facts.stats.parseErrors).toEqual([]);
  });

  it('uses what it imports, exports nothing another module is said not to use, and is no route by its name', async () => {
    const { run, said } = await analyzed({
      'package.json': manifest({}, { '@sveltejs/kit': '2.0.0', svelte: '5.0.0' }),
      'src/routes/+page.svelte': "<script module>\n  export const prerender = true;\n</script>\n<script lang=\"ts\">\n  import Card from '$lib/Card.svelte';\n  export let data;\n</script>\n<Card {data} />\n",
      'src/lib/Card.svelte': "<script>\n  import { label } from './label';\n  export let data;\n  export function reset() { data = label('none'); }\n</script>\n<p>{data}</p>\n",
      'src/lib/label.ts': 'export function label(name: string) { return name.toUpperCase(); }\nexport function never() { return 1; }\n',
      'src/lib/orphan.ts': 'export function alone() { return 1; }\n',
      'src/hooks.server.ts': 'export async function handle({ event, resolve }) { return resolve(event); }\n',
      'src/routes/+page.ts': 'export const load = () => ({ data: 1 });\n',
      'svelte.config.js': "export default { kit: { alias: { $lib: 'src/lib' } } };\n",
    });
    // What a component imports is in use; what nothing imports is not; the framework's own files are neither
    expect(said('architecture.unused-export').map((f) => f.says)).toEqual([
      '`never` is exported from src/lib/label.ts, and no product code uses it.',
      'No product code imports src/lib/orphan.ts, which exports `alone`.',
    ]);
    expect(run.coverage.notAssessed?.filter((n) => n.ruleId === 'architecture.unused-export')).toEqual([]);
    expect(run.facts.endpoints).toEqual([]);
    expect(run.facts.imports.find((i) => i.file === 'src/routes/+page.svelte')?.resolved).toBe('src/lib/Card.svelte');
    expect(run.facts.exports.filter((e) => e.file.endsWith('.svelte'))).toEqual([]);
  });
});

describe('where code runs', () => {
  const SSRF = 'security.request-chooses-server-url';
  const proxy = "export async function GET({ url }) {\n  const target = url.searchParams.get('to');\n  return fetch(target);\n}\n";

  it('is the server for the routes of a full-stack application, whatever it is built with', async () => {
    // SvelteKit declares its framework as a tool: the package answers requests because routes are read in it
    const kit = await analyzed({
      'package.json': manifest({}, { '@sveltejs/kit': '2.0.0', svelte: '5.0.0' }),
      'src/routes/proxy/+server.ts': proxy,
    });
    expect(kit.said(SSRF).map((f) => f.says)).toEqual(['1 server-side request in src/routes/proxy/+server.ts goes to a URL built from the request, with no check of its host (in GET).']);
    expect(kit.said(TIMEOUT).map((f) => f.severity)).toEqual(['medium']);
  });

  it('is the browser for a module that says so, in a package that answers requests', async () => {
    const { said } = await analyzed({
      'package.json': manifest({ next: '16.0.0', react: '19.0.0', 'react-dom': '19.0.0' }),
      'src/app/api/ping/route.ts': "export async function GET() { return Response.json({ up: (await fetch('https://status.example.com')).ok }); }\n",
      'src/components/like.tsx': "'use client';\nexport function Like() { return <button onClick={() => fetch('/api/like', { method: 'POST' })}>Like</button>; }\n",
      'src/app/page.tsx': "import { Like } from '../components/like';\nexport default function Home() { return <Like />; }\n",
    });
    expect(said(TIMEOUT).map((f) => [f.severity, f.says.split(' has ')[0]])).toEqual([
      ['medium', '1 outbound call in src/app/api/ping/route.ts'],
      ['low', '1 outbound call in src/components/like.tsx'],
    ]);
  });

  it('is the browser for a package built with a UI framework that answers no request', async () => {
    const { said } = await analyzed({
      'package.json': manifest({ react: '19.0.0', 'react-dom': '19.0.0' }, { vite: '7.0.0' }),
      'src/api.ts': "export const load = () => fetch('/api/items');\n",
      'src/main.tsx': "import { load } from './api';\nvoid load();\n",
    });
    expect(said(TIMEOUT).map((f) => f.severity)).toEqual(['low']);
  });
});

describe('a module that says nothing of its side', () => {
  const call = (url: string): string => `export const send = () => fetch('${url}');\n`;

  it('is the browser\'s when only browser code loads it, and the server\'s when anything else does', async () => {
    const { said } = await analyzed({
      'package.json': manifest({ next: '16.0.0', react: '19.0.0', 'react-dom': '19.0.0' }),
      'src/app/api/ping/route.ts': "import { send } from '../../../lib/both';\nexport async function GET() { return Response.json({ ok: (await send()).ok }); }\n",
      'src/components/like.tsx': "'use client';\nimport { send } from '../lib/browser';\nimport { send as other } from '../lib/both';\nexport function Like() { return <button onClick={() => { void send(); void other(); }}>Like</button>; }\n",
      'src/app/page.tsx': "import { Like } from '../components/like';\nexport default function Home() { return <Like />; }\n",
      // Loaded by the client component alone, and through it
      'src/lib/browser.ts': "import { deeper } from './deeper';\nexport const send = () => deeper();\n",
      'src/lib/deeper.ts': call('https://events.example.com/like').replace('send', 'deeper'),
      // Loaded by the client component and by a route
      'src/lib/both.ts': call('https://events.example.com/both'),
      // Only a test loads it: that says nothing of a side, and the package answers requests
      'src/lib/tested.ts': call('https://events.example.com/tested'),
      'src/lib/tested.test.ts': "import { send } from './tested';\ntest('sends', () => { void send(); });\n",
    });
    expect(said(TIMEOUT).map((f) => [f.severity, f.says.split(' has ')[0]])).toEqual([
      ['medium', '1 outbound call in src/lib/both.ts'],
      ['low', '1 outbound call in src/lib/deeper.ts'],
      ['medium', '1 outbound call in src/lib/tested.ts'],
    ]);
  });

  it('is what its name says where a framework splits a module by side, and a browser\'s call where the address has no host', async () => {
    const { said } = await analyzed({
      'package.json': manifest({ '@react-router/node': '7.0.0', react: '19.0.0', 'react-dom': '19.0.0' }, { '@react-router/dev': '7.0.0' }),
      'app/routes/mail.ts': "import { deliver } from '../utils/mail.server';\nexport async function action() { return deliver(); }\n",
      'app/utils/mail.server.ts': call('https://mail.example.com/send').replace('send =', 'deliver ='),
      'app/track.client.ts': call('https://events.example.com/seen'),
      // A route module holds both sides: its place says the server, and this call can only be a browser's
      'app/routes/like.tsx': "export async function loader() { return null; }\nexport default function Like() { return <button onClick={() => fetch('/action/like', { method: 'POST' })}>Like</button>; }\n",
    });
    expect(said(TIMEOUT).map((f) => [f.severity, f.says.split(' has ')[0]])).toEqual([
      ['low', '1 outbound call in app/routes/like.tsx'],
      ['low', '1 outbound call in app/track.client.ts'],
      ['medium', '1 outbound call in app/utils/mail.server.ts'],
    ]);
  });

  it('is not the browser\'s for being named a client where no UI is built', async () => {
    const { said } = await analyzed({
      'package.json': manifest({ fastify: '5.0.0' }),
      'src/billing.client.ts': call('https://billing.example.com/charge'),
      'src/server.ts': "import Fastify from 'fastify';\nimport { send } from './billing.client';\nconst app = Fastify();\napp.post('/charge', async () => (await send()).status);\n",
    });
    expect(said(TIMEOUT).map((f) => f.severity)).toEqual(['medium']);
  });
});

describe('what is read, as a sentence says it', () => {
  it('names a component for its script', () => {
    expect(parsedLanguageNames()).toBe('TypeScript, JavaScript, Python and Go, and the script of Vue, Svelte and Astro components');
  });
});
