#!/usr/bin/env node
/**
 * Measure the rules against code people read: every labeled location in
 * evaluation/precision/labels.json (public repositories at pinned commits,
 * each location judged true positive, false positive or debatable against
 * the code), analyzed again with the rules as they are now.
 *
 *   node scripts/precision.mjs [--out evaluation/precision/results.json] [--cache <dir>]
 *
 * For each rule: how many labeled true and false positives it still flags,
 * and its precision on them (debatable ones are counted apart, never as
 * either). The overall figure is of the audits' labels; a label that names
 * who added it (`by`) counts for its rule and is totalled apart.
 *
 * Each audit (the repositories labeled on one date: `audit` on a repository,
 * else the file's `labelled_at`) is reported twice. "When labeled": every
 * label was a finding the rules reported that day, so the labels alone say
 * how right the rules were on code they had not been corrected against, and
 * no later change to a rule moves that figure. "Now": what the rules as they
 * are still report of them, which corrections made on those very labels
 * improve. A repository whose labels are a draw (scripts/precision-sample.mjs
 * records how many locations each rule reported) also gets the figure
 * weighted by what each rule reported, since a draw of the same size from
 * every rule under-counts the rules that report most.
 *
 * With --out, the run also writes packages/analyzers/src/rules/judged.ts: for
 * each rule, what the audits judged of the findings it still reports. The
 * product reads it to bring each rule's stated precision to what was judged
 * (rebuild the analyzers after a run). For each
 * labeled false negative (a problem the audit found that no rule reported):
 * whether a rule that names that problem now has a finding there (same file,
 * within three lines). The label says which rules those are (`expects`, empty
 * when no rule is about it); a finding of any other rule at the same place
 * says something else and does not count. Needs git and the network to fetch
 * (each repository's history without file contents, then the commit's files);
 * run `pnpm --filter engine build` first. Deterministic: the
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
const cache = resolve(flag('--cache') ?? join(tmpdir(), 'precision'));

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
// A label that names who added it (`by`) was not part of an audit: counted for its rule, and apart in the totals
const audited = empty();
const added = empty();
// The repositories labeled on one date, with what the rules still report of them
const audits = new Map();
// Per rule, what the audits judged of the findings it still reports: what its precision is brought to
const judgedNow = new Map();
const stillReported = (rule) => {
  if (!judgedNow.has(rule)) judgedNow.set(rule, { true_positive: 0, false_positive: 0, debatable: 0 });
  return judgedNow.get(rule);
};
// Per rule, what the audits judged when they labeled: every such label was a finding the rule reported that day
const whenLabelled = new Map();
const firstJudged = (rule) => {
  if (!whenLabelled.has(rule)) whenLabelled.set(rule, { true_positive: 0, false_positive: 0, debatable: 0 });
  return whenLabelled.get(rule);
};
const auditOf = (repo) => {
  const date = repo.audit ?? corpus.labelled_at;
  if (!audits.has(date)) audits.set(date, { labelled_at: date, commits: [], now: empty(), drawn: [], rules: new Set() });
  return audits.get(date);
};
const runs = new Map();
const analyzed = async (url, commit) => {
  const key = `${url}@${commit}`;
  if (!runs.has(key)) runs.set(key, await analyzeProject(await checkout(cache, url, commit)));
  return runs.get(key);
};

for (const repo of corpus.repositories) {
  const run = await analyzed(repo.url, repo.commit);
  const audit = auditOf(repo);
  const commit = { url: repo.url, commit: repo.commit, true_positive: 0, false_positive: 0, debatable: 0 };
  audit.commits.push(commit);
  // per rule, as labeled: what the weighted figure of a draw is made of
  const asLabelled = new Map();
  for (const label of repo.labels) {
    const flagged = run.findings.some((f) => (f.metadata?.rule_id ?? f.analyzer_id) === label.rule && f.locations.some((l) => covers(l, label.file, label.line)));
    tally(label.rule)[label.label][flagged ? 'flagged' : 'missed']++;
    (label.by ? added : audited)[label.label][flagged ? 'flagged' : 'missed']++;
    if (label.by) continue;
    audit.now[label.label][flagged ? 'flagged' : 'missed']++;
    if (flagged) stillReported(label.rule)[label.label]++;
    commit[label.label]++;
    if (label.label !== 'debatable') audit.rules.add(label.rule);
    firstJudged(label.rule)[label.label]++;
    const counts = asLabelled.get(label.rule) ?? { true_positive: 0, false_positive: 0, debatable: 0 };
    counts[label.label]++;
    asLabelled.set(label.rule, counts);
  }
  if (repo.reported) {
    for (const rule of asLabelled.keys()) {
      if (!Number.isInteger(repo.reported[rule])) throw new Error(`${repo.url}: labels of ${rule}, but no count of what it reported (reported).`);
    }
    audit.drawn.push({ reported: repo.reported, asLabelled });
  }
}

const known = new Set(allRules().map((r) => r.id));
const caught = [];
for (const fn of corpus.false_negatives ?? []) {
  const where = `${fn.file}:${fn.line}`;
  if (!Array.isArray(fn.expects)) throw new Error(`The known miss at ${where} does not say which rules would report it (expects).`);
  const unknown = fn.expects.filter((id) => !known.has(id));
  if (unknown.length > 0) throw new Error(`The known miss at ${where} expects ${unknown.join(', ')}: no such rule.`);
  const run = await analyzed(fn.url, fn.commit);
  const by = run.findings
    .filter((f) => fn.expects.includes(f.metadata?.rule_id ?? f.analyzer_id) && f.locations.some((l) => covers(l, fn.file, fn.line, 3)))
    .map((f) => f.metadata?.rule_id ?? f.analyzer_id);
  caught.push({ file: fn.file, line: fn.line, kind: fn.kind, expects: fn.expects, caught_by: [...new Set(by)] });
}

const share = (right, wrong) => (right + wrong === 0 ? null : right / (right + wrong));
const precision = (t) => (t.true_positive.flagged + t.false_positive.flagged === 0 ? null : t.true_positive.flagged / (t.true_positive.flagged + t.false_positive.flagged));
/**
 * A draw takes the same number of locations from every rule, so a rule that reported 5 weighs as much as one that
 * reported 150. Weighted: each rule's share of true findings among those judged, times the locations it reported.
 */
const weighted = (drawn) => {
  let right = 0;
  let judgedLocations = 0;
  let reported = 0;
  for (const repo of drawn) {
    reported += Object.values(repo.reported).reduce((n, x) => n + x, 0);
    for (const [rule, c] of repo.asLabelled) {
      if (c.true_positive + c.false_positive === 0) continue;
      right += (c.true_positive / (c.true_positive + c.false_positive)) * repo.reported[rule];
      judgedLocations += repo.reported[rule];
    }
  }
  return judgedLocations === 0 ? null : { precision: right / judgedLocations, locations_reported: reported, locations_of_judged_rules: judgedLocations };
};
const byAudit = [...audits.values()].sort((a, b) => a.labelled_at.localeCompare(b.labelled_at)).map((a) => {
  const all = (k) => a.now[k].flagged + a.now[k].missed;
  const drawn = weighted(a.drawn);
  return {
    labelled_at: a.labelled_at,
    commits: a.commits.map((c) => ({ ...c, precision: share(c.true_positive, c.false_positive) })),
    rules_judged: a.rules.size,
    when_labelled: {
      true_positive: all('true_positive'), false_positive: all('false_positive'), debatable: all('debatable'),
      precision: share(all('true_positive'), all('false_positive')),
      ...(drawn ? { weighted_by_what_each_rule_reported: drawn } : {}),
    },
    now: {
      true_positive: a.now.true_positive.flagged, false_positive: a.now.false_positive.flagged, debatable: a.now.debatable.flagged,
      precision: share(a.now.true_positive.flagged, a.now.false_positive.flagged),
      true_positives_missed: a.now.true_positive.missed, false_positives_removed: a.now.false_positive.missed,
    },
  };
});
const table = [...rules.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([rule, t]) => ({
  rule, ...t, precision: precision(t),
  ...(judgedNow.has(rule) ? { judged_now: judgedNow.get(rule) } : {}),
  ...(whenLabelled.has(rule) ? { when_labelled: { ...whenLabelled.get(rule), precision: share(whenLabelled.get(rule).true_positive, whenLabelled.get(rule).false_positive) } } : {}),
}));
// The headline is the audit's labels alone; what a rule's author labeled is reported beside it, never mixed in
const sum = (k, s) => audited[k][s];
const overall = { true_positive: sum('true_positive', 'flagged'), false_positive: sum('false_positive', 'flagged'), debatable: sum('debatable', 'flagged') };
const addedLater = { true_positive: added.true_positive.flagged, false_positive: added.false_positive.flagged, debatable: added.debatable.flagged, true_positives_missed: added.true_positive.missed };
const result = {
  measured_at: new Date().toISOString().slice(0, 10),
  product_commit: execFileSync('git', ['-C', ROOT, 'rev-parse', 'HEAD']).toString().trim(),
  overall: { ...overall, precision: overall.true_positive / Math.max(1, overall.true_positive + overall.false_positive), rules_measured: judgedNow.size, true_positives_missed: sum('true_positive', 'missed'), false_positives_removed: sum('false_positive', 'missed') },
  audits: byAudit,
  labelled_by_others_than_the_audit: addedLater,
  rules: table,
  false_negatives: { total: caught.length, caught: caught.filter((c) => c.caught_by.length > 0).length, each: caught },
};

const pct = (x) => (x === null ? '  —  ' : `${Math.round(x * 100)}%`.padStart(5));
console.log('rule'.padEnd(46), 'TP flagged/missed', 'FP flagged/removed', 'debatable', 'precision');
for (const r of table) {
  console.log(r.rule.padEnd(46), `${r.true_positive.flagged}/${r.true_positive.missed}`.padStart(17), `${r.false_positive.flagged}/${r.false_positive.missed}`.padStart(18), `${r.debatable.flagged}`.padStart(9), pct(r.precision).padStart(9));
}
for (const a of byAudit) {
  const w = a.when_labelled;
  const n = a.now;
  console.log(`\naudit of ${a.labelled_at} (${a.commits.length} ${a.commits.length === 1 ? 'commit' : 'commits'}, ${a.rules_judged} rules with a judged finding):`);
  for (const c of a.commits) console.log(`  ${c.url.split('/').slice(-2).join('/')} @ ${c.commit.slice(0, 7)}: ${c.true_positive} true, ${c.false_positive} false, ${c.debatable} debatable`);
  console.log(`  when labeled: ${w.true_positive} of ${w.true_positive + w.false_positive} judged were true (${pct(w.precision).trim()}), ${w.debatable} debatable${w.weighted_by_what_each_rule_reported ? `; weighted by what each rule reported: ${pct(w.weighted_by_what_each_rule_reported.precision).trim()} (${w.weighted_by_what_each_rule_reported.locations_of_judged_rules} of ${w.weighted_by_what_each_rule_reported.locations_reported} reported locations are of rules with a judged finding)` : ''}`);
  console.log(`  now:           ${n.true_positive} of ${n.true_positive + n.false_positive} still flagged are true (${pct(n.precision).trim()}), ${n.debatable} debatable; ${n.true_positives_missed} true no longer flagged, ${n.false_positives_removed} false removed`);
}
console.log(`\noverall: ${overall.true_positive} true and ${overall.false_positive} false positives flagged (${pct(result.overall.precision).trim()} precision), ${overall.debatable} debatable; ${result.overall.true_positives_missed} true positives no longer flagged, ${result.overall.false_positives_removed} false positives removed`);
if (addedLater.true_positive + addedLater.false_positive + addedLater.debatable + addedLater.true_positives_missed > 0) {
  console.log(`labeled later by a rule's author (not in the figure above): ${addedLater.true_positive} true and ${addedLater.false_positive} false positives flagged, ${addedLater.debatable} debatable, ${addedLater.true_positives_missed} true positives missed`);
}
console.log(`known misses now reported by a rule that names them: ${result.false_negatives.caught} of ${result.false_negatives.total}`);
for (const c of caught) console.log(`  ${c.caught_by.length > 0 ? "caught" : "missed"}  ${c.file}:${c.line}  ${c.caught_by.length > 0 ? c.caught_by.join(", ") : c.expects.length > 0 ? `(expected ${c.expects.join(", ")})` : "(no rule is about this)"}`);
if (out) {
  writeFileSync(resolve(out), `${JSON.stringify(result, null, 2)}\n`);
  console.log(`written ${out}`);
  const rows = [...judgedNow.entries()].sort(([a], [b]) => a.localeCompare(b))
    .map(([rule, j]) => `  '${rule}': { true_positive: ${j.true_positive}, false_positive: ${j.false_positive}, debatable: ${j.debatable} },`);
  const judged = join(ROOT, 'packages/analyzers/src/rules/judged.ts');
  writeFileSync(judged, `/**
 * What reviewers judged of the findings each rule still reports, on the
 * audited repositories (evaluation/precision/labels.json). Written by
 * scripts/precision.mjs with its results; a test holds it to them. Each
 * rule's stated precision is brought to these counts (rules/index.ts).
 */

import type { Judged } from '#core';
import { PRODUCT } from './lib/product.mjs';

export const JUDGED: Readonly<Record<string, Judged>> = {
${rows.join('\n')}
};
`);
  console.log(`written ${judged}`);
}
