/**
 * What the ranking counts, on a real analysis: each finding with its own
 * severity and as many problems as it is. An import cycle is one problem
 * however many imports form it; a rule that fires once per location counts
 * each location.
 */

import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { priorityBreakdown, SEVERITY_WEIGHT } from '@recurrsive/opportunities';
import { analyzeProject, type AnalysisRun } from '../index.js';

let repo = '';
let run: AnalysisRun;

beforeAll(async () => {
  repo = await mkdtemp(join(tmpdir(), 'ranking-pipeline-'));
  await mkdir(join(repo, 'src'), { recursive: true });
  const files: Record<string, string> = {
    'package.json': JSON.stringify({ name: 'cycle-app', version: '1.0.0', private: true }),
    // Three modules importing each other at run time: one cycle
    'src/a.ts': "import { b } from './b';\nexport const a = () => b() + 1;\n",
    'src/b.ts': "import { c } from './c';\nexport const b = () => c() + 1;\n",
    'src/c.ts': "import { a } from './a';\nexport const c = () => (Math.random() > 2 ? a() : 0);\n",
    // Two outbound calls without a timeout: two problems
    'src/http.ts': "export async function one() { return fetch('https://api.example.com/1'); }\nexport async function two() { return fetch('https://api.example.com/2'); }\n",
  };
  for (const [path, text] of Object.entries(files)) await writeFile(join(repo, path), text);
  run = await analyzeProject(repo);
}, 60_000);

afterAll(() => rm(repo, { recursive: true, force: true }));

describe('the severity the ranking counts', () => {
  it('counts an import cycle once, however many imports form it', () => {
    const cycle = run.opportunities.find((o) => o.tags.includes('architecture.import-cycle'));
    expect(cycle, 'the cycle is found').toBeDefined();
    expect(cycle!.locations.length).toBe(3);
    expect(cycle!.severity_total).toBe(SEVERITY_WEIGHT[cycle!.severity]); // one problem
    expect(priorityBreakdown(cycle!).severity_total).toBe(SEVERITY_WEIGHT[cycle!.severity]);
  });

  it('counts each location of a rule that fires once per location', () => {
    const timeouts = run.opportunities.find((o) => o.tags.includes('reliability.http-call-without-timeout'));
    expect(timeouts, 'the calls without a timeout are found').toBeDefined();
    expect(timeouts!.locations.length).toBe(2);
    expect(timeouts!.severity_total).toBe(2 * SEVERITY_WEIGHT[timeouts!.severity]);
  });
});
