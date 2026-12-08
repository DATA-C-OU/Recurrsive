/**
 * What each import takes from its module and what each module exports from
 * its own code, read from real source text; and the source files a
 * package.json exposes.
 */

import { describe, it, expect } from 'vitest';
import { extractTypeScript } from '../extract/typescript.js';
import { manifestEntries, manifestSource } from '../extract/project.js';

const SOURCE = `
import def, { a, b as c } from './x';
import * as ns from './y';
import type { T } from './types';
import './effect';
export * from './all';
export * as tools from './tools';
export { one, two as deux } from './numbers';
const lazy = () => import('./lazy');
const legacy = require('./legacy');
export function used() { return helper(); }
export function recursive(n: number): number { return n ? recursive(n - 1) : 0; }
export function overload(a: string): string;
export function overload(a: number): number;
export function overload(a: unknown): unknown { return a; }
function helper() { return used() + ns.member + def + a + c; }
export class Runner { static make() { return new Runner(); } }
export const arrow = () => 1;
export const wrapped = ((n: number) => n) as (n: number) => number;
export const value = 3, { x, y: z } = legacy;
export interface Shape { a: number }
export type Alias = string;
export enum Colour { Red }
const local = 1;
function later() {}
export { local, later as laterName };
export default class Main {}
const q = arrow() + value + lazy;
`;

describe('what an import takes', () => {
  const imports = Object.fromEntries(extractTypeScript('src/m.ts', SOURCE).imports.map((i) => [i.specifier, i]));

  it('names what it takes as the module exports it: default, each named import\'s own name, the whole module', () => {
    expect(imports['./x']!.names).toEqual(['default', 'a', 'b']);
    expect(imports['./y']!.names).toEqual(['*']);
    expect(imports['./types']).toMatchObject({ names: ['T'], typeOnly: true });
    expect(imports['./effect']!.names).toEqual([]);
    // What cannot be told by name takes the module whole
    expect(imports['./lazy']).toMatchObject({ names: ['*'], dynamic: true });
    expect(imports['./legacy']!.names).toEqual(['*']);
  });

  it('reads what a `require` or a dynamic import takes where the call says so, and the whole module otherwise', () => {
    const taken = (code: string): string[] => extractTypeScript('src/m.ts', code).imports[0]!.names;
    expect(taken("const run = (await import('./x')).run;")).toEqual(['run']);
    expect(taken("const { a, b: renamed } = await import('./x');")).toEqual(['a', 'b']);
    expect(taken("const main = (await import('./x')).default;")).toEqual(['default']);
    expect(taken("const { join } = require('./x');")).toEqual(['join']);
    expect(taken("const sep = require('./x').sep;")).toEqual(['sep']);
    // Kept, passed on, spread, or read by a computed name: the module whole
    expect(taken("const m = await import('./x');")).toEqual(['*']);
    expect(taken("const { a, ...rest } = await import('./x');")).toEqual(['*']);
    expect(taken("import('./x').then((m) => m.run());")).toEqual(['*']);
    expect(taken("use(await import('./x'));")).toEqual(['*']);
    expect(taken("const { ['a' + n]: v } = await import('./x');")).toEqual(['*']);
  });

  it('says of an `export … from` what passes through, under which name', () => {
    expect(imports['./all']).toMatchObject({ names: ['*'], reexport: { '*': '*' } });
    expect(imports['./tools']).toMatchObject({ names: ['*'], reexport: { tools: '*' } });
    expect(imports['./numbers']).toMatchObject({ names: ['one', 'two'], reexport: { one: 'one', deux: 'two' } });
    expect(imports['./x']).not.toHaveProperty('reexport');
  });
});

describe('what a module exports from its own code', () => {
  const exports = Object.fromEntries(extractTypeScript('src/m.ts', SOURCE).exports.map((e) => [e.name, e]));

  it('lists each name with what it is, where it is declared', () => {
    expect(Object.fromEntries(Object.entries(exports).map(([name, e]) => [name, e.kind]))).toEqual({
      used: 'function', recursive: 'function', overload: 'function', Runner: 'class', arrow: 'function', wrapped: 'function',
      value: 'value', x: 'value', z: 'value', Shape: 'type', Alias: 'type', Colour: 'value', local: 'value', laterName: 'function', default: 'class',
    });
    expect(exports['Runner']!.loc).toMatchObject({ file: 'src/m.ts', line: 17 });
    // A name exported by a list is at its declaration, not at the list
    expect(exports['laterName']!.loc.line).toBe(25);
    // Nothing that is passed on from another module is its own export
    for (const passed of ['one', 'deux', 'tools']) expect(exports).not.toHaveProperty(passed);
  });

  it('says whether the module\'s own code uses it: outside its declaration and the statement that exports it', () => {
    const usedLocally = Object.entries(exports).filter(([, e]) => e.usedLocally).map(([name]) => name).sort();
    expect(usedLocally).toEqual(['arrow', 'used', 'value']);
    // Its own body does not count: a recursive function, a class that makes itself, an overload's signatures
    for (const name of ['recursive', 'Runner', 'overload']) expect(exports[name]!.usedLocally, name).toBe(false);
    // Nor does the export list that names it
    for (const name of ['local', 'laterName']) expect(exports[name]!.usedLocally, name).toBe(false);
    // Use is told by name: another thing of the same name in the module counts, so a rule that reads this says nothing rather than too much
    const shadowed = extractTypeScript('src/s.ts', 'export function id() {}\nexport const pick = (id: string) => id;').exports;
    expect(shadowed.find((e) => e.name === 'id')!.usedLocally).toBe(true);
  });

  it('reads JavaScript the same way, and nothing from a module without exports', () => {
    const js = extractTypeScript('lib/a.mjs', 'export function a() {}\nexport default function () {}\nconst b = a;');
    expect(js.exports.map((e) => [e.name, e.kind, e.usedLocally])).toEqual([['a', 'function', true], ['default', 'function', false]]);
    expect(extractTypeScript('lib/c.cjs', 'module.exports = { a: 1 };').exports).toEqual([]);
  });
});

describe('the source files a package.json exposes', () => {
  const paths = new Set(['pkg/src/index.ts', 'pkg/src/cli.ts', 'pkg/src/sub/index.ts', 'pkg/src/util.tsx', 'pkg/README.md', 'app/index.js', 'app/server.mjs', 'raw/main.js']);

  it('maps what a manifest names to the source it is built from', () => {
    expect(manifestSource('pkg', './dist/index.js', paths)).toBe('pkg/src/index.ts');
    expect(manifestSource('pkg', 'dist/index.d.ts', paths)).toBe('pkg/src/index.ts');
    expect(manifestSource('pkg', './dist/sub/index.js', paths)).toBe('pkg/src/sub/index.ts');
    expect(manifestSource('pkg', './dist/sub', paths)).toBe('pkg/src/sub/index.ts');
    expect(manifestSource('pkg', './lib/util.cjs', paths)).toBe('pkg/src/util.tsx');
    // A file the repository holds is itself
    expect(manifestSource('app', './server.mjs', paths)).toBe('app/server.mjs');
    expect(manifestSource('', 'app/index.js', paths)).toBe('app/index.js');
    expect(manifestSource('pkg', './dist/missing.js', paths)).toBeUndefined();
    expect(manifestSource('pkg', './dist/*.js', paths)).toBeUndefined();
  });

  it('reads main, exports with their conditions and subpaths, and bin', () => {
    expect(manifestEntries('pkg', { main: 'dist/index.js', bin: { tool: './dist/cli.js' } }, paths)).toEqual({ entries: { '.': 'pkg/src/index.ts' }, bins: ['pkg/src/cli.ts'] });
    expect(manifestEntries('pkg', { exports: { '.': { types: './dist/index.d.ts', import: './dist/index.js' }, './sub': './dist/sub/index.js', './*': './dist/*.js' } }, paths))
      .toEqual({ entries: { '.': 'pkg/src/index.ts', './sub': 'pkg/src/sub/index.ts' } });
    expect(manifestEntries('pkg', { exports: './dist/index.js' }, paths)).toEqual({ entries: { '.': 'pkg/src/index.ts' } });
    // Conditions directly under exports are all the package itself
    expect(manifestEntries('pkg', { exports: { import: './dist/index.js', require: './dist/index.cjs' } }, paths)).toEqual({ entries: { '.': 'pkg/src/index.ts' } });
    // A manifest that names nothing: its index file, when it has one
    expect(manifestEntries('app', {}, paths)).toEqual({ entries: { '.': 'app/index.js' } });
    expect(manifestEntries('raw', { bin: 'main.js' }, paths)).toEqual({ bins: ['raw/main.js'] });
    expect(manifestEntries('raw', {}, paths)).toEqual({});
  });
});
