/**
 * Each file's facts kept between analyses: an analysis that reads them from
 * the cache gives exactly what one that reads every file gives; a changed
 * file is read again, a deleted one's facts leave the cache, and facts kept
 * by other extraction code are not read. Real analyses of a real project.
 */

import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { cp, mkdtemp, readdir, readFile, rm, stat, utimes, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { analyzeProject, extractorVersion, FileFactCache } from '../index.js';

const FIXTURE = resolve(__dirname, 'fixtures/sample-app');
let dir = '';
let cacheFile = '';

/** What an analysis concluded, to compare two of them. */
const conclusions = (run: Awaited<ReturnType<typeof analyzeProject>>) => ({
  findings: run.findings.map((f) => [f.id, f.title, f.locations]).sort(),
  opportunities: run.opportunities.map((o) => [o.id, o.title, o.severity]),
  files: run.facts.stats.files,
  imports: run.facts.imports.map((i) => [i.file, i.specifier, i.resolved ?? null]).sort(),
});

/** The analysis and what its cache did. */
async function analyze(): Promise<{ run: Awaited<ReturnType<typeof analyzeProject>>; detail: string }> {
  let detail = '';
  const run = await analyzeProject(dir, { vulnerabilities: false, gitHistory: false, factCacheFile: cacheFile, onStage: (stage, d) => { if (stage === 'extract') detail = d; } });
  return { run, detail };
}

beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), 'recurrsive-fact-cache-'));
  await cp(FIXTURE, join(dir, 'app'), { recursive: true });
  dir = join(dir, 'app');
  cacheFile = join(dir, '..', 'facts.json');
});

afterAll(async () => {
  await rm(join(dir, '..'), { recursive: true, force: true });
});

describe('the facts of files, kept between analyses', () => {
  it('give the same conclusions as reading every file, and are reused while files do not change', async () => {
    const plain = await analyzeProject(dir, { vulnerabilities: false, gitHistory: false });
    const first = await analyze();
    expect(first.detail).not.toContain('unchanged');
    const second = await analyze();
    expect(second.detail).toMatch(/\(\d+ files unchanged since the last analysis, not read again\)$/);
    expect(conclusions(first.run)).toEqual(conclusions(plain));
    expect(conclusions(second.run)).toEqual(conclusions(plain));
  });

  it('read a changed file again, and what changed shows', async () => {
    const opened = await FileFactCache.open(cacheFile);
    const before = await analyze();
    await writeFile(join(dir, 'src/added.ts'), "export async function load() {\n  try { await fetch('https://example.com/data'); } catch {}\n}\n");
    const after = await analyze();
    expect(after.run.facts.stats.files).toBe(before.run.facts.stats.files + 1);
    expect(after.run.findings.some((f) => f.locations.some((l) => l.file === 'src/added.ts'))).toBe(true);
    // Every other file came from the cache
    const kept = await FileFactCache.open(cacheFile);
    expect(kept.get('src/added.ts', await readFile(join(dir, 'src/added.ts'), 'utf8'))).toBeDefined();
    expect(opened.get('src/added.ts', await readFile(join(dir, 'src/added.ts'), 'utf8'))).toBeUndefined();
  });

  it('keep only what the last analysis used: a deleted file\'s facts leave', async () => {
    const content = await readFile(join(dir, 'src/added.ts'), 'utf8');
    await rm(join(dir, 'src/added.ts'));
    await analyze();
    expect((await FileFactCache.open(cacheFile)).get('src/added.ts', content)).toBeUndefined();
  });

  it('are not read when other extraction code kept them', async () => {
    const [head, ...entries] = (await readFile(cacheFile, 'utf8')).split('\n');
    expect(head).toBe(`recurrsive-facts ${extractorVersion()}`);
    expect(entries.length).toBeGreaterThan(1);
    // Other code's, one cut short in its first line, what was kept as one JSON text before 2026-12-29, and nothing at all
    for (const other of [[`recurrsive-facts ${'0'.repeat(extractorVersion().length)}`, ...entries].join('\n'), 'recurrsive-fa', JSON.stringify({ version: extractorVersion(), entries: {} }), '']) {
      await writeFile(cacheFile, other);
      expect((await analyze()).detail, other.slice(0, 40)).not.toContain('unchanged');
      expect((await analyze()).detail).toContain('unchanged');
    }
  });

  it('are read as far as they were written: an entry that was cut short is no entry', async () => {
    const whole = await readFile(cacheFile);
    const lines = whole.toString('utf8').trimEnd().split('\n').length - 1;
    await writeFile(cacheFile, whole.subarray(0, -20));
    expect((await analyze()).detail).toContain(`(${lines - 1} files unchanged`);
    expect((await analyze()).detail).toContain(`(${lines} files unchanged`);
  });

  it('are not written again when nothing changed, and stay as they were when an analysis does not end', async () => {
    const before = await stat(cacheFile);
    await analyze();
    expect((await stat(cacheFile)).ino).toBe(before.ino);
    const cache = await FileFactCache.open(cacheFile);
    cache.set('src/new.ts', 'export {}', cache.get('src/server.ts', await readFile(join(dir, 'src/server.ts'), 'utf8'))!);
    cache.close();
    expect((await stat(cacheFile)).ino).toBe(before.ino);
    // and nothing is left beside it
    expect((await readdir(join(dir, '..'))).filter((name) => name.startsWith('facts.json'))).toEqual(['facts.json']);
  });

  it('are kept where there is no folder for them yet, and do without what an analysis that was ended left there', async () => {
    const folder = join(dir, '..', 'new', 'folder');
    const file = join(folder, 'facts.json');
    const analyzeInto = async (factCacheFile: string): Promise<string> => {
      let detail = '';
      await analyzeProject(dir, { vulnerabilities: false, gitHistory: false, factCacheFile, onStage: (stage, d) => { if (stage === 'extract') detail = d; } });
      return detail;
    };
    await analyzeInto(file);
    expect(await analyzeInto(file)).toContain('unchanged');
    // One that ended two hours ago, one that is at work now, and another project's
    for (const name of ['facts.json.1.aa.tmp', 'facts.json.2.bb.tmp', 'other.json.3.cc.tmp']) await writeFile(join(folder, name), 'x');
    const ago = new Date(Date.now() - 2 * 60 * 60 * 1000);
    await utimes(join(folder, 'facts.json.1.aa.tmp'), ago, ago);
    await utimes(join(folder, 'other.json.3.cc.tmp'), ago, ago);
    await writeFile(join(dir, 'src/more.ts'), 'export const more = 1;\n');
    await analyzeInto(file);
    await rm(join(dir, 'src/more.ts'));
    expect((await readdir(folder)).sort()).toEqual(['facts.json', 'facts.json.2.bb.tmp', 'other.json.3.cc.tmp']);
  });

  it('that cannot be kept cost an analysis nothing but the next one\'s time, and it says so', async () => {
    const plain = await analyzeProject(dir, { vulnerabilities: false, gitHistory: false });
    // a file stands where the folder would be
    await writeFile(join(dir, '..', 'taken'), '');
    let detail = '';
    const run = await analyzeProject(dir, { vulnerabilities: false, gitHistory: false, factCacheFile: join(dir, '..', 'taken', 'facts.json'), onStage: (stage, d) => { if (stage === 'extract') detail = d; } });
    expect(conclusions(run)).toEqual(conclusions(plain));
    expect(detail).toMatch(/\(what was read is not kept, so the next analysis reads every file again: .+\)$/);
  });

  it('are found whole wherever they stand, over what is read at a time', async () => {
    const long = join(dir, '..', 'long.json');
    const facts = (await FileFactCache.open(cacheFile)).get('src/server.ts', await readFile(join(dir, 'src/server.ts'), 'utf8'))!;
    const cache = await FileFactCache.open(long);
    // Entries of about 1.5 MB each: some end in one piece of 4 MB and some go on into the next
    const said = (n: number): string => `é${n} `.repeat(300_000);
    for (let n = 0; n < 9; n++) cache.set(`f${n}.ts`, 'x', { ...facts, imports: [{ ...facts.imports[0]!, specifier: said(n) }] });
    cache.save();
    const kept = await FileFactCache.open(long);
    for (let n = 0; n < 9; n++) expect(kept.get(`f${n}.ts`, 'x')?.imports[0]?.specifier === said(n), `entry ${n}`).toBe(true);
    kept.close();
  });

  it('are given out as copies: what an analysis does to them does not reach the cache', async () => {
    const cache = await FileFactCache.open(cacheFile);
    const content = await readFile(join(dir, 'src/server.ts'), 'utf8');
    const once = cache.get('src/server.ts', content)!;
    once.imports.length = 0;
    expect(cache.get('src/server.ts', content)!.imports.length).toBeGreaterThan(0);
  });
});
