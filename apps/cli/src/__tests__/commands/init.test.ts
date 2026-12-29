/**
 * `init` on real directories: what it says it will check is what
 * the analysis's own inventory holds, and the files it writes are the ones
 * the loader reads.
 */

import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { existsSync } from 'node:fs';
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { runCli as run } from '../helpers/run-cli.js';
import { surveyProject } from '../../commands/init.js';
import { PRODUCT } from '#core';

let dir: string;

async function put(path: string, content: string): Promise<void> {
  await mkdir(join(dir, path, '..'), { recursive: true });
  await writeFile(join(dir, path), content, 'utf-8');
}

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'init-'));
});

afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

describe('init', () => {
  it('a first analysis writes the same .gitignore, so what it writes is not committed and the configuration is', async () => {
    await put('package.json', JSON.stringify({ name: 'shop-api' }));
    await put('src/index.ts', 'export const answer = 42;\n');

    expect((await run(dir, 'analyze', dir)).exitCode).toBe(0);
    const ignore = await readFile(join(dir, PRODUCT.folder, '.gitignore'), 'utf-8');
    expect(ignore.split('\n')).toEqual(expect.arrayContaining(['*', '!.gitignore', '!config.json']));
    // `init` afterwards finds it there and keeps it
    expect((await run(dir, 'init', dir)).output).not.toContain('.gitignore');
  });

  it('writes no .gitignore into a results directory the project chose itself', async () => {
    await put('package.json', JSON.stringify({ name: 'shop-api' }));
    await put('src/index.ts', 'export const answer = 42;\n');
    await put(`${PRODUCT.folder}/config.json`, JSON.stringify({ version: '1', project: { name: 'shop-api' }, output: { directory: 'analysis' } }));

    expect((await run(dir, 'analyze', dir)).exitCode).toBe(0);
    expect(existsSync(join(dir, 'analysis', 'findings.json'))).toBe(true);
    expect(existsSync(join(dir, 'analysis', '.gitignore'))).toBe(false);
  });

  it('writes the config the loader reads, the reports directory and a .gitignore that keeps the config', async () => {
    await put('package.json', JSON.stringify({ name: 'shop-api', dependencies: { 'next-auth': '4.0.0' } }));
    await put('src/index.ts', 'export const answer = 42;\n');

    const { output, exitCode } = await run(dir, 'init', dir);
    expect(exitCode).toBe(0);

    const config = JSON.parse(await readFile(join(dir, PRODUCT.folder, 'config.json'), 'utf-8'));
    expect(config.project).toEqual({ name: 'shop-api' });
    expect(config.analyzers).toEqual({ enabled: ['*'], disabled: [] });
    expect(existsSync(join(dir, PRODUCT.folder, 'reports'))).toBe(true);
    expect(existsSync(join(dir, PRODUCT.folder, 'snapshots'))).toBe(false);
    const ignore = await readFile(join(dir, PRODUCT.folder, '.gitignore'), 'utf-8');
    expect(ignore.split('\n')).toEqual(expect.arrayContaining(['*', '!.gitignore', '!config.json']));

    // What it reports is what an analysis reads, not a guess from dependency names
    expect(output).toContain('shop-api');
    expect(output).toMatch(/Code:\s+TypeScript 1/);
    expect(output).not.toMatch(/next\.js|Frameworks|AI Providers/i);

    // The loader reads what init wrote: `config` shows the same name
    expect((await run(dir, 'config', 'get', 'project.name')).output).toContain('shop-api');
  });

  it('counts only the code the rules check, per language, and not dependencies or build output', async () => {
    await put('package.json', JSON.stringify({ name: 'mixed' }));
    await put('src/a.ts', 'export const a = 1;\n');
    await put('src/b.tsx', 'export const b = 2;\n');
    await put('scripts/c.mjs', 'export const c = 3;\n');
    await put('worker/app.py', 'def handler():\n    return 1\n');
    await put('src/generated/client.generated.ts', 'export const g = 1;\n');
    await put('node_modules/dep/index.js', 'module.exports = 1;\n');
    await put('dist/index.js', 'export const built = 1;\n');

    const survey = await surveyProject(dir);
    expect(survey.name).toBe('mixed');
    expect(survey.checked).toEqual([['typescript', 2], ['javascript', 1], ['python', 1]]);
    expect(survey.code.unread).toEqual({});
  });

  it('says when there is no code it can check, and which source files it will not read', async () => {
    await put('Cargo.toml', '[package]\nname = "svc"\nversion = "0.1.0"\n');
    await put('src/main.rs', 'fn main() {}\n');

    const { output, exitCode } = await run(dir, 'init', dir);
    expect(exitCode).toBe(0);
    expect(output).toContain(`No code that ${PRODUCT.name} reads was found here (it reads TypeScript, JavaScript, Python and Go, and the script of Vue, Svelte and Astro components): the rules that read code will not run, and an analysis will say so.`);
    expect(output).toContain(`1 source file will not be read by the rules that read code (Rust 1): ${PRODUCT.name} reads TypeScript, JavaScript, Python and Go, and the script of Vue, Svelte and Astro components.`);
    expect(output).not.toMatch(/Code:/);
    // No package.json: the directory names the project
    const config = JSON.parse(await readFile(join(dir, PRODUCT.folder, 'config.json'), 'utf-8'));
    expect(config.project.name).toBe(basename(dir));
  });

  it('leaves an existing config alone unless --force, and keeps an existing .gitignore', async () => {
    await put(`${PRODUCT.folder}/config.json`, JSON.stringify({ version: '1', project: { name: 'kept' } }));
    await put(`${PRODUCT.folder}/.gitignore`, '# mine\n');

    const first = await run(dir, 'init', dir);
    expect(first.exitCode).toBe(0);
    expect(first.output).toContain('already initialized');
    expect(first.output).toContain('--force');
    expect(JSON.parse(await readFile(join(dir, PRODUCT.folder, 'config.json'), 'utf-8')).project.name).toBe('kept');

    await run(dir, 'init', dir, '--force');
    expect(JSON.parse(await readFile(join(dir, PRODUCT.folder, 'config.json'), 'utf-8')).project.name).toBe(basename(dir));
    expect(await readFile(join(dir, PRODUCT.folder, '.gitignore'), 'utf-8')).toBe('# mine\n');
  });

  it('refuses a path that is not a directory, and creates nothing', async () => {
    const missing = join(dir, 'nowhere');
    const gone = await run(dir, 'init', missing);
    expect(gone.exitCode).toBe(1);
    expect(gone.output).toContain(`Path does not exist: ${missing}`);
    expect(existsSync(missing)).toBe(false);

    await put('notes.txt', 'not a project\n');
    const file = await run(dir, 'init', join(dir, 'notes.txt'));
    expect(file.exitCode).toBe(1);
    expect(file.output).toContain('Not a directory');
    expect((await run(dir, 'analyze', join(dir, 'notes.txt'))).output).toContain('Not a directory');
  });
});
