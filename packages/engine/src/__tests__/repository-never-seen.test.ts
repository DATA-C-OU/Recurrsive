/**
 * What is said of a repository nobody prepared for an analysis: a project
 * in two languages, a workspace of many packages, an API described in part.
 * Found on 2026-12-30 by a collaborator who analyzed six large public
 * repositories in production: one was told 1,605 times that its Python
 * manifest does not declare its JavaScript packages, and three failed their
 * gate on what stood in stories, test modules and examples.
 */

import { afterAll, describe, expect, it } from 'vitest';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { analyzeProject } from '../index.js';
import type { AnalysisRun } from '../index.js';

const roots: string[] = [];
afterAll(async () => { await Promise.all(roots.map((root) => rm(root, { recursive: true, force: true }))); });

async function analyzed(files: Record<string, string>): Promise<AnalysisRun> {
  const root = await mkdtemp(join(tmpdir(), 'never-seen-'));
  roots.push(root);
  for (const [path, content] of Object.entries(files)) {
    await mkdir(dirname(join(root, path)), { recursive: true });
    await writeFile(join(root, path), content);
  }
  return analyzeProject(root, { gitHistory: false });
}

const lines = (...text: string[]): string => `${text.join('\n')}\n`;
/** A rule's findings: what each says first, and how severe each of its places is. */
const said = (run: AnalysisRun, ruleId: string): string[] => run.findings.filter((f) => f.metadata?.['rule_id'] === ruleId)
  .map((f) => `${f.description.split('\n\n')[0]} [${[...new Set(f.locations.map((l) => l.severity ?? f.severity))].sort().join(', ')}]`).sort();
const at = (run: AnalysisRun, ruleId: string): string[] => run.findings.filter((f) => f.metadata?.['rule_id'] === ruleId).flatMap((f) => f.locations.map((l) => `${l.file}:${l.start_line}`)).sort();

describe('a manifest governs the code of its own ecosystem', () => {
  const BOTH = {
    // A Python service with its web client beside it: two manifests in one directory
    'pyproject.toml': lines('[project]', 'name = "shop"', 'version = "1.0.0"', 'dependencies = ["fastapi==0.115.0"]'),
    'package.json': JSON.stringify({ name: 'shop-web', private: true, dependencies: { svelte: '^5.0.0' } }),
    'backend/main.py': lines('from fastapi import FastAPI', 'import httpx', '', 'app = FastAPI()'),
    'src/app.ts': lines("import { mount } from 'svelte';", "import dayjs from 'dayjs';", 'export const start = () => mount(dayjs);'),
    // A page's script kept inside the Python package: still JavaScript's to install
    'backend/templates/pyproject.toml': lines('[project]', 'name = "templates"', 'version = "1.0.0"'),
    'backend/templates/widget.js': lines("import { mount } from 'svelte';", "import tippy from 'tippy.js';", 'export const widget = () => mount(tippy);'),
  };

  it('holds an import to what its own language installs from, never to the other list beside it', async () => {
    const run = await analyzed(BOTH);
    // `svelte` is declared where JavaScript declares; of the two that are not, package.json is named, and no Python manifest
    expect(said(run, 'dependency.undeclared-import')).toEqual(['package.json does not declare `tippy.js`, `dayjs`, imported by 2 files. [high]']);
  });
});

describe('a package imported and not declared', () => {
  it('is as severe as what happens without it: nothing installs it, or another package of the repository happens to', async () => {
    const run = await analyzed({
      'package.json': JSON.stringify({ name: 'shop', private: true, workspaces: ['packages/*'] }),
      'package-lock.json': JSON.stringify({ name: 'shop', lockfileVersion: 3, packages: { '': { name: 'shop' }, 'node_modules/uuid': { version: '9.0.1' }, 'node_modules/ms': { version: '2.1.3' } } }),
      'packages/api/package.json': JSON.stringify({ name: '@shop/api', version: '1.0.0', dependencies: { uuid: '^9.0.0' } }),
      'packages/api/src/index.ts': lines("import { v4 } from 'uuid';", 'export const id = (): string => v4();'),
      'packages/mail/package.json': JSON.stringify({ name: '@shop/mail', version: '1.0.0' }),
      // `uuid` is another package's, `ms` is in the lockfile for one, `@shop/api` is of this repository, and nothing installs `nodemailer`
      'packages/mail/src/index.ts': lines("import { v4 } from 'uuid';", "import ms from 'ms';", "import { id } from '@shop/api';", "import { createTransport } from 'nodemailer';", 'export const send = () => [v4(), ms(1), id(), createTransport()];'),
    });
    expect(said(run, 'dependency.undeclared-import')).toEqual([
      'packages/mail/package.json does not declare `uuid`, `ms`, `@shop/api`, `nodemailer`, imported by 1 file. 3 of them are installed for another package of the repository: the import works until that changes, or this package is installed on its own. [high, medium]',
    ]);
    const [finding] = run.findings.filter((f) => f.metadata?.['rule_id'] === 'dependency.undeclared-import');
    expect(finding!.locations.map((l) => `${l.start_line} ${l.severity ?? finding!.severity}`)).toEqual(['1 medium', '2 medium', '3 medium', '4 high']);
  });
});

describe('an import of a package of the same repository', () => {
  const WORKSPACE = {
    'package.json': JSON.stringify({ name: 'shop', private: true, workspaces: ['packages/*', 'apps/*'] }),
    // No `exports`: a path into the package names its file, as the installer links it
    'packages/lib/package.json': JSON.stringify({ name: '@shop/lib', version: '1.0.0', private: true, dependencies: { 'sanitize-html': '^2.13.0' } }),
    'packages/lib/markdownToSafeHTML.ts': lines(
      "import sanitizeHtml from 'sanitize-html';",
      'export function markdownToSafeHTML(markdown: string | null) {',
      "  if (!markdown) return '';",
      '  const safe = sanitizeHtml(markdown);',
      "  let listed = safe.replace(/<ul>/g, \"<ul style='margin-left: 12px'>\").replace(/<a\\s+href=/g, \"<a target='_blank' href=\");",
      "  listed = listed.replace(/<li>([^<]+)<\\/li>/g, '<li>$1</li>');",
      '  return listed;',
      '}',
      'export const unused = (): number => 1;',
    ),
    // What the manifest exposes under a name leads to the source it is built from
    'packages/text/package.json': JSON.stringify({ name: '@shop/text', version: '1.0.0', exports: { '.': './dist/index.js', './escape': './dist/escape.js' } }),
    'packages/text/src/index.ts': lines("export { escapeText } from './escape';"),
    'packages/text/src/escape.ts': lines("export const escapeText = (text: string): string => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');"),
    'apps/web/package.json': JSON.stringify({ name: '@shop/web', version: '1.0.0', dependencies: { '@shop/lib': 'workspace:*', '@shop/text': 'workspace:*', react: '^19.0.0' } }),
    'apps/web/src/page.tsx': lines(
      "import { markdownToSafeHTML } from '@shop/lib/markdownToSafeHTML';",
      "import { escapeText } from '@shop/text';",
      'export const Page = ({ about, name }: { about: string; name: string }) => <>',
      '  <div dangerouslySetInnerHTML={{ __html: markdownToSafeHTML(about) }} />',
      '  <p dangerouslySetInnerHTML={{ __html: escapeText(name) }} />',
      '  <i dangerouslySetInnerHTML={{ __html: about }} />',
      '</>;',
    ),
  };

  it('leads to the file it names, so that what is known of that file is known where it is imported', async () => {
    const run = await analyzed(WORKSPACE);
    const joined = Object.fromEntries(run.facts.imports.filter((i) => i.file === 'apps/web/src/page.tsx').map((i) => [i.specifier, `${i.kind} ${i.resolved}`]));
    expect(joined).toEqual({ '@shop/lib/markdownToSafeHTML': 'workspace packages/lib/markdownToSafeHTML.ts', '@shop/text': 'workspace packages/text/src/index.ts' });
    // Made safe in another package of the repository is made safe: only what nothing was done to is found
    expect(at(run, 'security.html-injection')).toEqual(['apps/web/src/page.tsx:6']);
    // And an export is used or not by what the import takes, not by the whole package being open to anyone
    expect(said(run, 'architecture.unused-export')).toEqual(['`unused` is exported from packages/lib/markdownToSafeHTML.ts, and no product code uses it. [low]']);
  });
});

describe('HTML made of the program\'s own text', () => {
  const page = (...body: string[]): Record<string, string> => ({
    'package.json': JSON.stringify({ name: 'page', version: '1.0.0', private: true, dependencies: { react: '^19.0.0' } }),
    'src/embed.css': 'p { margin: 0 }\n',
    'src/page.tsx': lines("import css from './embed.css?inline';", "import sheet from './embed.css';", ...body),
  });

  it('is not found: an escape written out in steps, a value written in the code, a setting of the deployment, a stylesheet of its own', async () => {
    const run = await analyzed(page(
      'const RULES = { prefetch: [{ urls: ["/pricing"], eagerness: "moderate" }], on: true, after: -1, none: null };',
      'export const Page = ({ code }: { code: string }) => <>',
      "  <pre dangerouslySetInnerHTML={{ __html: code.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/\\n/g, '<br>') }} />",
      '  <script type="speculationrules" dangerouslySetInnerHTML={{ __html: `${JSON.stringify(RULES)}` }} />',
      '  <script dangerouslySetInnerHTML={{ __html: `window.tag = "${process.env.NEXT_PUBLIC_TAG_ID}"; ${JSON.stringify({ id: 1 }, null, 2)}` }} />',
      '  <style dangerouslySetInnerHTML={{ __html: css + sheet }} />',
      '</>;',
      'document.head.appendChild(document.createElement("style")).innerHTML = css;',
    ));
    expect(at(run, 'security.html-injection')).toEqual([]);
  });

  it('is found where a step puts markup back, or the value is somebody else\'s', async () => {
    const run = await analyzed(page(
      'export const Page = ({ code, rules }: { code: string; rules: string[] }) => <>',
      "  <pre dangerouslySetInnerHTML={{ __html: code.replace(/</g, '&lt;').replace(/&lt;/g, '<') }} />",
      "  <pre dangerouslySetInnerHTML={{ __html: code.replace(/</g, '&lt;').replace(/@/g, code) }} />",
      '  <script dangerouslySetInnerHTML={{ __html: JSON.stringify({ urls: rules }) }} />',
      "  <pre dangerouslySetInnerHTML={{ __html: code.replace(/>/g, '&gt;') }} />",
      '</>;',
    ));
    expect(at(run, 'security.html-injection')).toEqual(['src/page.tsx:4', 'src/page.tsx:5', 'src/page.tsx:6', 'src/page.tsx:7']);
  });
});

describe('a value a file itself calls an example', () => {
  // Made up here in the shapes such values have: none was ever issued
  const made = ['Vq8rT2xLm9pZ4wKs', 'Jd6hNb3cYf7uAe1G'].join('');
  const issued = ['sk', 'live', ['51Nq8rT2xLm9pZ4wKsJd6hNb', '3cYf7uAe1GqW5tR8'].join('')].join('_');

  it('is no credential under the name of one: in what code hands an API\'s description, in a configuration, in a list kept for examples', async () => {
    const run = await analyzed({
      'package.json': JSON.stringify({ name: 'api', version: '1.0.0', private: true }),
      'src/client.dto.ts': lines(
        'export class CreatedClient {',
        `  @ApiProperty({ example: { clientId: "c1", clientSecret: "${made}" } })`,
        '  data!: unknown;',
        '}',
        `export const examples = [{ apiKey: "${made}" }];`,
        // What is used is no example, whatever stands beside it
        `export const settings = { apiKey: "${made}" };`,
      ),
      // A configuration that shows what a value looks like beside the one it uses
      'config/service.yaml': lines('responses:', '  examples:', '    created:', '      value:', `        access_token: ${made}`, 'upstream:', `  access_token: ${made}`),
    });
    expect(at(run, 'security.hardcoded-credential')).toEqual(['config/service.yaml:7', 'src/client.dto.ts:6']);
  });

  it('is one all the same in the format a provider issues: a real key is real wherever it is shown', async () => {
    const run = await analyzed({
      'package.json': JSON.stringify({ name: 'api', version: '1.0.0', private: true }),
      'src/client.dto.ts': lines('export class Charged {', `  @ApiProperty({ example: { key: "${issued}" } })`, '  data!: unknown;', '}'),
    });
    expect(at(run, 'security.hardcoded-credential')).toEqual(['src/client.dto.ts:2']);
  });
});

describe('a description of part of an API', () => {
  const routes = (count: number): string => lines("import express from 'express';", 'export const app = express();', ...Array.from({ length: count }, (_, i) => `app.get('/items${i}', (_req, res) => { res.json({}); });`));
  const describing = (paths: string[]): string => JSON.stringify({ openapi: '3.0.0', info: { title: 'Shop', version: '1' }, paths: Object.fromEntries(paths.map((p) => [p, { get: { responses: { 200: { description: 'ok' } } } }])) });
  const project = (count: number, paths: string[]): Record<string, string> => ({
    'package.json': JSON.stringify({ name: 'shop', version: '1.0.0', private: true, dependencies: { express: '^5.0.0' } }),
    'src/app.ts': routes(count),
    'docs/openapi.json': describing(paths),
  });

  it('is one question about the document, not a finding for each route it does not have', async () => {
    // One client's description: 2 of 120 routes, and an operation of its own that no route answers
    const run = await analyzed(project(120, ['/items0', '/items1', '/gone']));
    expect(said(run, 'api.spec-drift')).toEqual([
      'docs/openapi.json describes 2 of the 120 routes in code, and 1 operation it documents has no route. Either it describes a part of the API and nothing says which, or it was left behind: generate the description from the code, or accept this with the reason. [low]',
    ]);
    expect(at(run, 'api.spec-drift')).toEqual(['docs/openapi.json:1']);
  });

  it('is held to the code route by route where it describes most of it, or where what it lacks is a list a person works through', async () => {
    const most = await analyzed(project(4, ['/items0', '/items1', '/items2']));
    expect(said(most, 'api.spec-drift')).toEqual(['1 of 4 routes in code is missing from docs/openapi.json. [medium]']);
    expect(at(most, 'api.spec-drift')).toEqual(['docs/openapi.json:1', 'src/app.ts:6']);
    const few = await analyzed(project(12, ['/items0', '/items1']));
    expect(said(few, 'api.spec-drift')).toEqual(['10 of 12 routes in code are missing from docs/openapi.json. [medium]']);
    expect(at(few, 'api.spec-drift')).toHaveLength(11);
  });
});
