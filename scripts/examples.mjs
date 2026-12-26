#!/usr/bin/env node
/**
 * What each rule finds, and the same code done as it advises, checked by the
 * rule itself: every example under evaluation/examples (a file for a rule, a
 * part for a language it reads) is made into a small repository and analyzed
 * as any project is. As found, the rule has to find it; as advised, it has to
 * find nothing, and no other rule something it did not find before.
 *
 *   node scripts/examples.mjs [rule…]           check, and write what the product shows of them
 *
 * What it writes, packages/analyzers/src/examples/written.ts, is what the
 * website, the dashboard, the command line, the API and MCP show with a rule.
 * Needs `pnpm --filter @recurrsive/engine... build` first.
 */

import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { analyzeProject } from '../packages/engine/dist/index.js';
import { checkExample, readExamples, shownExample, writtenExamples } from './lib/examples.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const DIR = join(ROOT, 'evaluation/examples');
const only = process.argv.slice(2);
const files = readdirSync(DIR).filter((f) => f.endsWith('.md') && f !== 'README.md').sort();

let wrong = 0;
const written = {};
for (const file of files) {
  const rule = file.slice(0, -3);
  const examples = readExamples(readFileSync(join(DIR, file), 'utf8'), file);
  written[rule] = examples.map(shownExample);
  if (only.length > 0 && !only.includes(rule)) continue;
  for (const example of examples) {
    const problems = await checkExample(rule, example, analyzeProject);
    if (problems.length > 0) { wrong++; console.log(`${rule} (${example.language}): ${problems.join('; ')}`); }
  }
}
if (only.length === 0 && wrong === 0) {
  const out = join(ROOT, 'packages/analyzers/src/examples/written.ts');
  writeFileSync(out, writtenExamples(written));
  console.log(`written ${out}`);
}
console.log(`${files.length} rules, ${Object.values(written).reduce((n, e) => n + e.length, 0)} examples${wrong > 0 ? `, ${wrong} wrong` : ''}`);
process.exit(wrong > 0 ? 1 : 0);
