#!/usr/bin/env node
/**
 * Draw the findings of a repository the rules have not been measured on, for
 * someone to judge against the code before any rule is corrected on them.
 *
 *   node scripts/precision-sample.mjs <git url> <commit> [--per-rule 5] [--cache <dir>] [--out sample.json]
 *
 * Analyses the commit with the rules as they are (no model, no lookup) and
 * writes, for each rule that reported something, its first locations in file
 * and line order (so the draw does not depend on who draws it): the rule, what
 * it is based on, the sentence it said, and where. The judge reads the code at
 * each and labels it true_positive, false_positive or debatable; the labels go
 * into evaluation/precision/labels.json under the commit, and
 * scripts/precision.mjs then reports them as they were when labeled, which
 * later corrections to the rules do not change.
 *
 * Needs git and the network to fetch; run `pnpm --filter @recurrsive/engine build` first.
 */

import { writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkout } from './corpus.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const flag = (name) => (args.includes(name) ? args[args.indexOf(name) + 1] : undefined);
const [url, commit] = args.filter((a, i) => !a.startsWith('--') && !(args[i - 1] ?? '').startsWith('--'));
if (!url || !/^[0-9a-f]{40}$/.test(commit ?? '')) {
  console.error('Usage: node scripts/precision-sample.mjs <git url> <full commit sha> [--per-rule 5] [--cache <dir>] [--out sample.json]');
  process.exit(2);
}
const perRule = Number(flag('--per-rule') ?? 5);
if (!Number.isInteger(perRule) || perRule < 1) {
  console.error('--per-rule takes a whole number of at least 1.');
  process.exit(2);
}
const cache = resolve(flag('--cache') ?? join(tmpdir(), 'recurrsive-precision'));
const out = flag('--out');

const { analyzeProject } = await import(join(ROOT, 'packages/engine/dist/index.js'));
const { allRules } = await import(join(ROOT, 'packages/analyzers/dist/index.js'));
const basis = new Map(allRules().map((r) => [r.id, r.basis]));

const dir = await checkout(cache, url, commit);
const run = await analyzeProject(dir);

/** Every reported location, with the sentence its finding said. */
const reported = run.findings.flatMap((f) => f.locations.map((l) => ({
  rule: f.metadata?.rule_id ?? f.analyzer_id,
  title: f.title,
  said: f.description,
  file: l.file,
  line: l.start_line ?? 1,
  ...(l.end_line && l.end_line !== l.start_line ? { end_line: l.end_line } : {}),
})));
const byRule = new Map();
for (const r of reported) byRule.set(r.rule, [...(byRule.get(r.rule) ?? []), r]);

const sample = [...byRule.entries()].sort(([a], [b]) => a.localeCompare(b)).flatMap(([rule, locations]) => locations
  .sort((a, b) => a.file.localeCompare(b.file) || a.line - b.line)
  .slice(0, perRule)
  .map((l) => ({ ...l, basis: basis.get(rule) ?? '', reported_by_rule: locations.length })));

const result = {
  url,
  commit,
  checked_out_at: dir,
  rules_ran: run.coverage.rules,
  findings: run.findings.length,
  locations: reported.length,
  rules_that_reported: byRule.size,
  per_rule: perRule,
  sample,
};
if (out) writeFileSync(resolve(out), `${JSON.stringify(result, null, 1)}\n`);
console.log(`${url} @ ${commit.slice(0, 12)}: ${run.findings.length} findings at ${reported.length} locations from ${byRule.size} rules; ${sample.length} drawn (the first ${perRule} of each rule)`);
for (const [rule, locations] of [...byRule.entries()].sort(([a], [b]) => a.localeCompare(b))) console.log(`  ${rule.padEnd(52)} ${String(locations.length).padStart(4)} reported, ${Math.min(perRule, locations.length)} drawn`);
if (out) console.log(`written ${out}`);
