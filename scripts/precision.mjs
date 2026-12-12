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
 * either). The overall figure is of the audit's labels; a label that names
 * who added it (`by`) counts for its rule and is totalled apart. For each
 * labelled false negative (a problem the audit found that no rule reported):
 * whether a rule that names that problem now has a finding there (same file,
 * within three lines). The label says which rules those are (`expects`, empty
 * when no rule is about it); a finding of any other rule at the same place
 * says something else and does not count. Needs git and the network to fetch
 * (each repository's history without file contents, then the commit's files);
 * run `pnpm --filter @recurrsive/engine build` first. Deterministic: the
 * same rules and the same commits give the same numbers (history is read
 * up to each commit, never up to today).
 */

import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkout } from './corpus.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const flag = (name) => (args.includes(name) ? args[args.indexOf(name) + 1] : undefined);
const out = flag('--out');
const cache = resolve(flag('--cache') ?? join(tmpdir(), 'recurrsive-precision'));

const { analyzeProject } = await import(join(ROOT, 'packages/engine/dist/index.js'));
const { allRules } = await import(join(ROOT, 'packages/analyzers/dist/index.js'));
const corpus = JSON.parse(readFileSync(join(ROOT, 'evaluation/precision/labels.json'), 'utf8'));

const covers = (l, file, line, slack = 0) => l.file === file && l.start_line !== undefined
  && line >= l.start_line - slack && line <= Math.max(l.start_line, l.end_line ?? l.start_line) + slack;

const empty = () => ({ true_positive: { flagged: 0, missed: 0 }, false_positive: { flagged: 0, missed: 0 }, debatable: { flagged: 0, missed: 0 } });
const rules = new Map();
const tally = (rule) => {
  if (!rules.has(rule)) rules.set(rule, empty());
  return rules.get(rule);
};
// A label that names who added it (`by`) was not part of the audit: counted for its rule, and apart in the totals
const audited = empty();
const added = empty();
const measured = new Set();
const runs = new Map();
const analysed = async (url, commit) => {
  const key = `${url}@${commit}`;
  if (!runs.has(key)) runs.set(key, await analyzeProject(checkout(cache, url, commit)));
  return runs.get(key);
};

for (const repo of corpus.repositories) {
  const run = await analysed(repo.url, repo.commit);
  for (const label of repo.labels) {
    const flagged = run.findings.some((f) => (f.metadata?.rule_id ?? f.analyzer_id) === label.rule && f.locations.some((l) => covers(l, label.file, label.line)));
    tally(label.rule)[label.label][flagged ? 'flagged' : 'missed']++;
    (label.by ? added : audited)[label.label][flagged ? 'flagged' : 'missed']++;
    // a rule has a measured precision when the audit could judge at least one finding it still flags
    if (!label.by && flagged && label.label !== 'debatable') measured.add(label.rule);
  }
}

const known = new Set(allRules().map((r) => r.id));
const caught = [];
for (const fn of corpus.false_negatives ?? []) {
  const where = `${fn.file}:${fn.line}`;
  if (!Array.isArray(fn.expects)) throw new Error(`The known miss at ${where} does not say which rules would report it (expects).`);
  const unknown = fn.expects.filter((id) => !known.has(id));
  if (unknown.length > 0) throw new Error(`The known miss at ${where} expects ${unknown.join(', ')}: no such rule.`);
  const run = await analysed(fn.url, fn.commit);
  const by = run.findings
    .filter((f) => fn.expects.includes(f.metadata?.rule_id ?? f.analyzer_id) && f.locations.some((l) => covers(l, fn.file, fn.line, 3)))
    .map((f) => f.metadata?.rule_id ?? f.analyzer_id);
  caught.push({ file: fn.file, line: fn.line, kind: fn.kind, expects: fn.expects, caught_by: [...new Set(by)] });
}

const precision = (t) => (t.true_positive.flagged + t.false_positive.flagged === 0 ? null : t.true_positive.flagged / (t.true_positive.flagged + t.false_positive.flagged));
const table = [...rules.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([rule, t]) => ({ rule, ...t, precision: precision(t) }));
// The headline is the audit's labels alone; what a rule's author labelled is reported beside it, never mixed in
const sum = (k, s) => audited[k][s];
const overall = { true_positive: sum('true_positive', 'flagged'), false_positive: sum('false_positive', 'flagged'), debatable: sum('debatable', 'flagged') };
const addedLater = { true_positive: added.true_positive.flagged, false_positive: added.false_positive.flagged, debatable: added.debatable.flagged, true_positives_missed: added.true_positive.missed };
const result = {
  measured_at: new Date().toISOString().slice(0, 10),
  recurrsive_commit: execFileSync('git', ['-C', ROOT, 'rev-parse', 'HEAD']).toString().trim(),
  overall: { ...overall, precision: overall.true_positive / Math.max(1, overall.true_positive + overall.false_positive), rules_measured: measured.size, true_positives_missed: sum('true_positive', 'missed'), false_positives_removed: sum('false_positive', 'missed') },
  labelled_by_others_than_the_audit: addedLater,
  rules: table,
  false_negatives: { total: caught.length, caught: caught.filter((c) => c.caught_by.length > 0).length, each: caught },
};

const pct = (x) => (x === null ? '  —  ' : `${Math.round(x * 100)}%`.padStart(5));
console.log('rule'.padEnd(46), 'TP flagged/missed', 'FP flagged/removed', 'debatable', 'precision');
for (const r of table) {
  console.log(r.rule.padEnd(46), `${r.true_positive.flagged}/${r.true_positive.missed}`.padStart(17), `${r.false_positive.flagged}/${r.false_positive.missed}`.padStart(18), `${r.debatable.flagged}`.padStart(9), pct(r.precision).padStart(9));
}
console.log(`\noverall: ${overall.true_positive} true and ${overall.false_positive} false positives flagged (${pct(result.overall.precision).trim()} precision), ${overall.debatable} debatable; ${result.overall.true_positives_missed} true positives no longer flagged, ${result.overall.false_positives_removed} false positives removed`);
if (addedLater.true_positive + addedLater.false_positive + addedLater.debatable + addedLater.true_positives_missed > 0) {
  console.log(`labelled later by a rule's author (not in the figure above): ${addedLater.true_positive} true and ${addedLater.false_positive} false positives flagged, ${addedLater.debatable} debatable, ${addedLater.true_positives_missed} true positives missed`);
}
console.log(`known misses now reported by a rule that names them: ${result.false_negatives.caught} of ${result.false_negatives.total}`);
for (const c of caught) console.log(`  ${c.caught_by.length > 0 ? "caught" : "missed"}  ${c.file}:${c.line}  ${c.caught_by.length > 0 ? c.caught_by.join(", ") : c.expects.length > 0 ? `(expected ${c.expects.join(", ")})` : "(no rule is about this)"}`);
if (out) {
  writeFileSync(resolve(out), `${JSON.stringify(result, null, 2)}\n`);
  console.log(`written ${out}`);
}
