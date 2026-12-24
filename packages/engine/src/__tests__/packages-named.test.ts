/**
 * The packages a project names otherwise than by importing them, read from a
 * real directory: a dependency a stylesheet, a tool or a bundler's plugin
 * loads is used, and one nothing names is not.
 */

import { afterAll, describe, expect, it } from 'vitest';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { analyzeProject } from '../index.js';
import { packageBehind } from '../extract/packages-named.js';

const roots: string[] = [];
afterAll(async () => { for (const root of roots) await rm(root, { recursive: true, force: true }); });

describe('a package named otherwise than by an import of its name', () => {
  it('is used, whatever names it, and one nothing names is not', async () => {
    const root = await mkdtemp(join(tmpdir(), 'recurrsive-named-'));
    roots.push(root);
    const range = '^1.0.0';
    const files: Record<string, string> = {
      'package.json': JSON.stringify({
        name: 'named', version: '1.0.0', private: true, type: 'module',
        dependencies: Object.fromEntries(['svelte', 'tailwind-scrollbar', '@fontsource/inter', 'normalize.css', 'open-props', 'babel-plugin-x', '@iconify-json/bi', '@zumer/snapdom', 'pg-native', '@parser/go', 'pino-pretty', 'libxml2-wasm', 'left-pad', 'kleur', '@formkit/pro'].map((name) => [name, range])),
      }, null, 2),
      'src/main.css': '@import "tailwindcss";\n@plugin "tailwind-scrollbar" {\n  nocompatible: true;\n}\n@import url(\'@fontsource/inter/400.css\');\n/* left-pad is only spoken of here */\n',
      'src/theme.scss': '@use "~normalize.css/normalize";\n',
      'src/App.svelte': `<script>\nimport { onMount } from 'svelte';\nimport Robot from '~icons/bi/robot';\nonMount(() => {});\n</script>\n<Robot />\n<style>\n@import "open-props/style";\n</style>\n`,
      'src/capture.ts': "export const source = () => import('../node_modules/@zumer/snapdom/dist/snapdom.js?url');\n",
      'src/drivers.ts': "const DRIVERS = { fast: 'pg-native', plain: 'pg' };\nconst GRAMMARS = ['@parser/go/bindings'];\nexport const driver = (kind: keyof typeof DRIVERS) => require(DRIVERS[kind]);\nexport const grammar = (n: number) => import(GRAMMARS[n]!);\n",
      'src/log.ts': "export const target = { target: require.resolve('pino-pretty') };\n",
      // An import kept from the compiler's hands
      'src/xml.ts': "const load = new Function('name', 'return import(name)') as (name: string) => Promise<unknown>;\nexport const xml = () => load('libxml2-wasm/lib/nodejs.mjs');\n",
      // Code that was commented out loads nothing
      'src/main.ts': "export const theme = 'dark';\n// const pro = await import(/* @vite-ignore */ '@formkit/pro');\n",
      // Loads what it names, and speaks of a package in a string: that is no use of it
      'src/said.ts': "export const said = 'kleur';\nexport const path = require('node:path');\n",
      'babel.config.js': "export default { plugins: [['babel-plugin-x', { loose: true }]] };\n",
    };
    for (const [path, content] of Object.entries(files)) {
      await mkdir(dirname(join(root, path)), { recursive: true });
      await writeFile(join(root, path), content);
    }
    const run = await analyzeProject(root);
    expect(run.coverage.unreadable).toBeUndefined();
    const unused = run.findings.filter((f) => f.metadata?.['rule_id'] === 'dependency.unused-runtime-dependency');
    expect(unused.map((f) => f.metadata?.['data'])).toEqual([{ packages: ['left-pad', 'kleur', '@formkit/pro'] }]);
  });

  it('is told by the specifier', () => {
    expect(packageBehind('../../../node_modules/@zumer/snapdom/dist/snapdom.js?url')).toBe('@zumer/snapdom');
    expect(packageBehind('../node_modules/a/node_modules/b/index.js')).toBe('b');
    expect(packageBehind('~icons/eos-icons/loading')).toBe('@iconify-json/eos-icons');
    expect(packageBehind('./icons/bi/robot')).toBeUndefined();
    expect(packageBehind('zod/v4')).toBeUndefined();
  });
});
