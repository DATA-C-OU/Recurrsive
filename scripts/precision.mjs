#!/usr/bin/env node
/**
 * Measure the rules against code people read: every labelled location in
 * evaluation/precision/labels.json (public repositories at pinned commits,
 * each location judged true positive, false positive or debatable against
 * the code), analysed again with the rules as they are now.
 *
 *   node scripts/precision.mjs [--out evaluation/precision/results.json] [--cache <dir>]
 *
 * For each rule: how many labelled true and false positives it still flags,
 * and its precision on them (debatable ones are counted apart, never as
 * either). For each labelled false negative: whether any finding now points
 * at it (same file, within three lines). Needs git and the network to fetch
 * (each repository's history without file contents, then the commit's files);
 * run `pnpm --filter @recurrsive/engine build` first. Deterministic: the
 * same rules and the same commits give the same numbers (history is read
 * up to each commit, never up to today).
 */

import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const flag = (name) => (args.includes(name) ? args[args.indexOf(name) + 1] : undefined);
const out = flag('--out');
const cache = resolve(flag('--cache') ?? join(tmpdir(), 'recurrsive-precision'));

const { analyzeProject } = await import(join(ROOT, 'packages/engine/dist/index.js'));
const corpus = JSON.parse(readFileSync(join(ROOT, 'evaluation/precision/labels.json'), 'utf8'));

/** A clone of the repository at the commit, made once and kept in the cache. */
function checkout(url, commit) {
  const dir = join(cache, `${url.split('/').slice(-2).join('-')}-${commit.slice(0, 12)}`);
  const git = (...a) => execFileSync('git', a, { stdio: ['ignore', 'pipe', 'pipe'] }).toString().trim();
  if (!existsSync(join(dir, '.git'))) {
    mkdirSync(dir, { recursive: true });
    git('-C', dir, 'init', '-q');
    git('-C', dir, 'remote', 'add', 'origin', url);
    // The whole history without file contents (the rules that read history need it), then the commit's files
    git('-C', dir, 'fetch', '-q', '--filter=blob:none', 'origin', commit);
    git('-C', dir, '-c', 'advice.detachedHead=false', 'checkout', '-q', 'FETCH_HEAD');
  } else if (existsSync(join(dir, '.git', 'shallow'))) {
    git('-C', dir, 'fetch', '-q', '--filter=blob:none', '--unshallow', 'origin', commit); // a cache made before history was read
  }
  if (git('-C', dir, 'rev-parse', 'HEAD') !== commit) throw new Error(`${dir} is not at ${commit}`);
  return dir;
}

const covers = (l, file, line, slack = 0) => l.file === file && l.start_line !== undefined
  && line >= l.start_line - slack && line <= Math.max(l.start_line, l.end_line ?? l.start_line) + slack;

const rules = new Map();
const tally = (rule) => {
  if (!rules.has(rule)) rules.set(rule, { true_positive: { flagged: 0, missed: 0 }, false_positive: { flagged: 0, missed: 0 }, debatable: { flagged: 0, missed: 0 } });
  return rules.get(rule);
};
const runs = new Map();
const analysed = async (url, commit) => {
  const key = `${url}@${commit}`;
  if (!runs.has(key)) runs.set(key, await analyzeProject(checkout(url, commit)));
  return runs.get(key);
};

for (const repo of corpus.repositories) {
  const run = await analysed(repo.url, repo.commit);
  for (const label of repo.labels) {
    const flagged = run.findings.some((f) => (f.metadata?.rule_id ?? f.analyzer_id) === label.rule && f.locations.some((l) => covers(l, label.file, label.line)));
    tally(label.rule)[label.label][flagged ? 'flagged' : 'missed']++;
  }
}

const caught = [];
for (const fn of corpus.false_negatives ?? []) {
  const run = await analysed(fn.url, fn.commit);
  const by = run.findings.filter((f) => f.locations.some((l) => covers(l, fn.file, fn.line, 3))).map((f) => f.metadata?.rule_id ?? f.analyzer_id);
  caught.push({ file: fn.file, line: fn.line, kind: fn.kind, caught_by: [...new Set(by)] });
}

const precision = (t) => (t.true_positive.flagged + t.false_positive.flagged === 0 ? null : t.true_positive.flagged / (t.true_positive.flagged + t.false_positive.flagged));
const table = [...rules.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([rule, t]) => ({ rule, ...t, precision: precision(t) }));
const sum = (k, s) => table.reduce((n, r) => n + r[k][s], 0);
const overall = { true_positive: sum('true_positive', 'flagged'), false_positive: sum('false_positive', 'flagged'), debatable: sum('debatable', 'flagged') };
const result = {
  measured_at: new Date().toISOString().slice(0, 10),
  recurrsive_commit: execFileSync('git', ['-C', ROOT, 'rev-parse', 'HEAD']).toString().trim(),
  overall: { ...overall, precision: overall.true_positive / Math.max(1, overall.true_positive + overall.false_positive), true_positives_missed: sum('true_positive', 'missed'), false_positives_removed: sum('false_positive', 'missed') },
  rules: table,
  false_negatives: { total: caught.length, caught: caught.filter((c) => c.caught_by.length > 0).length, each: caught },
};

const pct = (x) => (x === null ? '  —  ' : `${Math.round(x * 100)}%`.padStart(5));
console.log('rule'.padEnd(46), 'TP flagged/missed', 'FP flagged/removed', 'debatable', 'precision');
for (const r of table) {
  console.log(r.rule.padEnd(46), `${r.true_positive.flagged}/${r.true_positive.missed}`.padStart(17), `${r.false_positive.flagged}/${r.false_positive.missed}`.padStart(18), `${r.debatable.flagged}`.padStart(9), pct(r.precision).padStart(9));
}
console.log(`\noverall: ${overall.true_positive} true and ${overall.false_positive} false positives flagged (${pct(result.overall.precision).trim()} precision), ${overall.debatable} debatable; ${result.overall.true_positives_missed} true positives no longer flagged, ${result.overall.false_positives_removed} false positives removed`);
console.log(`false negatives now caught: ${result.false_negatives.caught} of ${result.false_negatives.total}`);
if (out) {
  writeFileSync(resolve(out), `${JSON.stringify(result, null, 2)}\n`);
  console.log(`written ${out}`);
}
