/**
 * Each file's facts kept between analyses: an analysis that reads them from
 * the cache gives exactly what one that reads every file gives; a changed
 * file is read again, a deleted one's facts leave the cache, and facts kept
 * by other extraction code are not read. Real analyses of a real project.
 */

import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { cp, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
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
    const data = JSON.parse(await readFile(cacheFile, 'utf8')) as { version: string; entries: Record<string, unknown> };
    expect(data.version).toBe(extractorVersion());
    expect(Object.keys(data.entries).length).toBeGreaterThan(0);
    await writeFile(cacheFile, JSON.stringify({ ...data, version: 'other-extraction-code' }));
    const { detail } = await analyze();
    expect(detail).not.toContain('unchanged');
  });

  it('are given out as copies: what an analysis does to them does not reach the cache', async () => {
    const cache = await FileFactCache.open(cacheFile);
    const content = await readFile(join(dir, 'src/server.ts'), 'utf8');
    const once = cache.get('src/server.ts', content)!;
    once.imports.length = 0;
    expect(cache.get('src/server.ts', content)!.imports.length).toBeGreaterThan(0);
  });
});
