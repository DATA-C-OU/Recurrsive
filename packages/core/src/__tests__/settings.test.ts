/**
 * One list of settings, `.env.example`, held to the code both ways: a
 * setting on it is read by something, and one the code reads is on it. The
 * compose file gives the server all of it, and every document that shows how
 * to host the product shows the commands CI runs.
 *
 * Found on 2026-12-25: a second list, for Docker, offered some twenty
 * settings nothing read (Datadog, Sentry, New Relic and others) and one that
 * made the server refuse every analysis; the compose file passed a few of
 * those that are read; and the README's commands stopped at the first secret.
 */

import { describe, expect, it } from 'vitest';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { PRODUCT } from '../product.js';

const ROOT = resolve(__dirname, '../../../..');
const read = (file: string): string => readFileSync(join(ROOT, file), 'utf8');

/** Read from the environment, and nobody's to set for the product. */
const NOT_OURS: Record<string, string> = {
  FORCE_COLOR: 'what any terminal program heeds',
  NO_COLOR: 'what any terminal program heeds',
  XDG_CACHE_HOME: 'where a person’s system keeps caches',
  NEXT_RUNTIME: 'set by Next.js',
  [PRODUCT.setting('BUILD_COMMIT')]: 'set by the images, from GIT_SHA',
  NAME: 'an example in a comment about reading other projects',
};
/** What a pipeline says of itself to what it runs is read in one file, and is nobody's to set. */
const OF_A_PIPELINE = new Set([...read('apps/cli/src/local/pipeline.ts').matchAll(/\benv\['([A-Z][A-Z0-9_]+)'\]/g)].map((m) => m[1]!));
/** On the list, and read elsewhere than in the code. */
const READ_ELSEWHERE: Record<string, string> = {
  POSTGRES_PASSWORD: 'compose.yaml',
  GIT_SHA: 'compose.yaml',
  TEST_DATABASE_URL: 'apps/server/src/__tests__/store-contract.test.ts',
};

const listed = [...new Set([...read('.env.example').matchAll(/^#? ?([A-Z][A-Z0-9_]+)=/gm)].map((m) => m[1]!))].sort();

/** The settings the code reads: `env.X`, `env['X']`, and a name given to what reads a number or a limit. */
const readByCode = (() => {
  const found = new Set<string>();
  // What a rule is shown with is code of nobody's: analyzers/src/examples holds it as text
  const code = (dir: string): string[] => readdirSync(join(ROOT, dir), { recursive: true, encoding: 'utf8' })
    .filter((f) => /\.(ts|tsx|mjs)$/.test(f) && !/(^|\/)(node_modules|dist|\.next|__tests__|examples)\//.test(f)).map((f) => join(dir, f));
  const sources = ['apps', 'packages'].flatMap((top) => readdirSync(join(ROOT, top)).map((name) => `${top}/${name}/src`)).filter((src) => existsSync(join(ROOT, src))).flatMap(code);
  for (const file of sources) {
    for (const [, named, asked, given] of read(file).matchAll(/\benv(?:\.|\[\s*['"])([A-Z][A-Z0-9_]+)|\benv: '([A-Z][A-Z0-9_]+)'|\b(?:numberFrom|limitFromEnv|variable)\('([A-Z][A-Z0-9_]+)'/g)) found.add((named ?? asked ?? given)!);
    // One that carries the product's name is written without it: `env[PRODUCT.setting('X')]`
    for (const [, own] of read(file).matchAll(/(?:\benv\[|\benv: |\b(?:numberFrom|limitFromEnv|variable)\()PRODUCT\.setting\('([A-Z][A-Z0-9_]+)'\)/g)) found.add(PRODUCT.setting(own!));
  }
  return found;
})();

describe('the list of settings', () => {
  it('has none that nothing reads', () => {
    expect(listed.length).toBeGreaterThan(40);
    expect(listed.filter((name) => !readByCode.has(name) && !(READ_ELSEWHERE[name] && read(READ_ELSEWHERE[name]).includes(name)))).toEqual([]);
  });

  it('has every one the code reads', () => {
    expect([...readByCode].filter((name) => !listed.includes(name) && !NOT_OURS[name] && !OF_A_PIPELINE.has(name)).sort()).toEqual([]);
    expect(listed.filter((name) => OF_A_PIPELINE.has(name)), 'a setting of ours, read as a pipeline’s').toEqual([]);
    expect(Object.keys(NOT_OURS).filter((name) => !readByCode.has(name)), 'excused, and read by nothing').toEqual([]);
  });

  it('is the only one, and the compose file gives the server all of it', () => {
    expect(readdirSync(ROOT, { recursive: false, encoding: 'utf8' }).concat(readdirSync(join(ROOT, 'docker'))).filter((f) => /^\.env\..*example|\.example$/.test(f))).toEqual(['.env.example']);
    const compose = read('compose.yaml');
    const server = compose.slice(compose.indexOf('\n  server:'), compose.indexOf('\n  dashboard:'));
    expect(server).toMatch(/env_file:\n\s+- path: \.env\n/);
    expect([...compose.matchAll(/\$\{([A-Z][A-Z0-9_]+)/g)].map((m) => m[1]!).filter((name) => !listed.includes(name))).toEqual([]);
  });

  it('has every setting the documents name', () => {
    const table = read('apps/website/src/app/docs/deployment/page.tsx');
    const named = [...table.matchAll(/^\s+\['([A-Z][A-Z0-9_]+)(?:', '| )/gm)].map((m) => m[1]!);
    expect(named.length).toBeGreaterThan(5);
    const inDeployment = [...read('docs/DEPLOYMENT.md').matchAll(new RegExp(`\`((?:${PRODUCT.settings.slice(0, -1)}|OUTBOUND|RATE_LIMIT|BACKUP|AUDIT|SESSION|TRUST|PUBLIC|DASHBOARD|DATABASE|GRAPH|CORS)_[A-Z0-9_]+)(?:=[^\`]*)?\``, 'g'))].map((m) => m[1]!);
    expect([...new Set([...named, ...inDeployment])].filter((name) => !listed.includes(name) && !NOT_OURS[name])).toEqual([]);
  });
});

describe('how to host it', () => {
  it('is said the same everywhere, in the commands CI runs', async () => {
    const { documentedCommands } = (await import(new URL('../../../../scripts/self-host.mjs', import.meta.url).href)) as { documentedCommands(): string };
    const commands = documentedCommands();
    expect(commands).toMatch(/^docker compose up /m);
    expect(read('README.md')).toContain(commands);
    expect(read('apps/website/src/lib/self-hosting.ts')).toContain(commands);
    for (const page of ['deployment', 'getting-started']) expect(read(`apps/website/src/app/docs/${page}/page.tsx`)).toContain('{SELF_HOST}');
    expect(read('.github/workflows/ci.yml')).toContain('run: node scripts/self-host.mjs');
  });
});
