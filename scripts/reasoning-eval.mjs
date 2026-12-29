#!/usr/bin/env node
/**
 * Measure the model's readings against code people read: every finding in
 * evaluation/reasoning/cases.json (the rules' findings at the labeled
 * locations of the precision corpus, frozen), read by the configured model
 * exactly as an analysis has it read (the explanation's verdict, then the
 * debate), and each verdict compared with the label a person gave.
 *
 *   LLM_API_KEY=… node scripts/reasoning-eval.mjs \
 *     [--out evaluation/reasoning/results.json] [--cache <dir>] [--readings <file>]
 *     [--cases <file>] [--only <rule pattern>] [--no-debate] [--debate-all] [--dry-run]
 *
 * A reading is right when a true positive is "confirmed" or a false positive
 * is a "likely_false_positive", wrong when it is the other way round (a real
 * problem dismissed, a false alarm endorsed), and an abstention when it is
 * "unclear". Locations labeled debatable are reported apart. A finding with
 * no line (a missing file, a project-level fact) is shown no code, so it gets
 * no verdict: counted as not read.
 *
 * It asks the model, so it costs tokens (it prints how many). Readings are
 * kept in --readings (default: in the cache) and asked again only when what
 * the model would be shown changed, so a second run costs what changed.
 * --dry-run lists what would be asked and asks nothing. Run
 * `pnpm turbo run build --filter=reasoning --filter=engine` first.
 */

import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkout } from './corpus.mjs';
import { PRODUCT } from './lib/product.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const flag = (name) => (args.includes(name) ? args[args.indexOf(name) + 1] : undefined);
const has = (name) => args.includes(name);
const cache = resolve(flag('--cache') ?? join(tmpdir(), 'precision'));
const out = flag('--out');
const readingsPath = resolve(flag('--readings') ?? join(cache, 'reasoning-readings.json'));
const only = flag('--only') ? new RegExp(flag('--only')) : null;
const dryRun = has('--dry-run');
const withDebate = !has('--no-debate');
/** Debate every verdict, not only the ones an analysis debates: what its choice of verdicts leaves on the table. */
const debateAll = has('--debate-all');

const { analyzeProject } = await import(join(ROOT, 'packages/engine/dist/index.js'));
const { buildOpportunities } = await import(join(ROOT, 'packages/opportunities/dist/index.js'));
const { explainOpportunities, explanationInput, explanationInputHash, debateVerdicts, codeContext, readSourceExcerpt, llmFromEnvironment } = await import(join(ROOT, 'packages/reasoning/dist/index.js'));

const corpus = JSON.parse(readFileSync(resolve(flag('--cases') ?? join(ROOT, 'evaluation/reasoning/cases.json')), 'utf8'));
const llm = dryRun ? null : llmFromEnvironment();
if (!dryRun && !llm) {
  console.error(`${PRODUCT.setting('LLM_API_KEY')} is not set: the evaluation asks the configured model (see docs/DEPLOYMENT.md). --dry-run lists what it would ask.`);
  process.exit(2);
}

/** Locations one reading shows code for, at most (the explanation's own limit). */
const PER_READING = 6;
/** Findings whose own words the opportunity text quotes, at most (the builder's limit). */
const FINDINGS_PER_READING = 5;
/** A fixed moment for the opportunities built here: nothing the model reads depends on it. */
const BUILT_AT = '2026-01-01T00:00:00.000Z';

const atOf = (l) => `${l.file}${l.start_line ? `:${l.start_line}` : ''}`;

/**
 * The readings to ask for one repository: its labeled findings, a rule at a
 * time, a few per reading, so that every labeled location is one whose code
 * the model is shown.
 */
function readingsOf(repo) {
  const findings = new Map(repo.findings.map((f) => [f.key, f]));
  const groups = new Map();
  for (const c of repo.cases) {
    if (only && !only.test(c.rule)) continue;
    const key = `${c.rule}@${findings.get(c.finding).rules_at}`;
    if (!groups.has(key)) groups.set(key, new Map());
    const perFinding = groups.get(key);
    perFinding.set(c.finding, [...(perFinding.get(c.finding) ?? []), c]);
  }
  const passes = [];
  for (const perFinding of groups.values()) {
    const units = [];
    for (const [finding, cases] of perFinding) {
      for (let i = 0; i < cases.length; i += PER_READING) units.push({ finding, cases: cases.slice(i, i + PER_READING) });
    }
    let current = null;
    for (const unit of units) {
      const fits = current && current.findings.length < FINDINGS_PER_READING && !current.findings.includes(unit.finding) && current.cases.length + unit.cases.length <= PER_READING;
      if (!fits) passes.push((current = { findings: [], cases: [] }));
      current.findings.push(unit.finding);
      current.cases.push(...unit.cases);
    }
  }
  return passes.map((p) => {
    const built = buildOpportunities(p.findings.map((key) => {
      const { key: _key, rules_at: _version, ...finding } = findings.get(key);
      return { ...finding, evidence: [], tags: [], created_at: BUILT_AT };
    }), { project: repo.url.split('/').pop(), now: BUILT_AT })[0];
    const want = new Set(p.cases.map((c) => c.at));
    // The labeled locations first: they are the ones whose code is shown
    const locations = [...built.locations.filter((l) => want.has(atOf(l))), ...built.locations.filter((l) => !want.has(atOf(l)))];
    return { ...p, want, rulesAt: findings.get(p.findings[0]).rules_at, opportunity: { ...built, locations } };
  });
}

const saved = existsSync(readingsPath) ? JSON.parse(readFileSync(readingsPath, 'utf8')) : {};
const usage = { input_tokens: 0, output_tokens: 0 };
const debate = { debated: 0, reused: 0, upheld: 0, changed: 0, disputed: 0, unresolved: 0 };
const each = [];
const failures = [];
let asked = 0;
let reused = 0;
let model;

async function pool(items, size, work) {
  const queue = [...items];
  await Promise.all(Array.from({ length: Math.min(size, queue.length) }, async () => {
    for (let next = queue.shift(); next; next = queue.shift()) await work(next);
  }));
}

for (const repo of corpus.repositories) {
  const passes = readingsOf(repo);
  if (passes.length === 0) continue;
  const name = repo.url.split('/').slice(-2).join('/');
  if (dryRun) {
    console.log(`${name}@${repo.commit.slice(0, 8)}: ${passes.length} readings`);
    for (const p of passes) console.log(`  ${p.opportunity.reasoning.proposer.replace('rule:', '')} (rules at ${p.rulesAt}): ${[...p.want].join(', ')}`);
    continue;
  }
  const dir = await checkout(cache, repo.url, repo.commit);
  const context = codeContext(dir, (await analyzeProject(dir)).facts);
  await pool(passes, 4, async (p) => {
    // Only the labeled locations are shown, to the first reader and to the debate alike
    const excerpt = (file, line, endLine) => (p.want.has(`${file}:${line}`) ? readSourceExcerpt(dir, file, line, endLine) : null);
    const shown = { ...context, construct: (file, line, endLine) => (p.want.has(`${file}:${line}`) ? context.construct(file, line, endLine) : null) };
    // A reading kept from an earlier run answers the same question: what the model would be shown is unchanged
    const before = saved[explanationInputHash(explanationInput(p.opportunity, excerpt))];
    const reading = `${p.opportunity.reasoning.proposer.replace('rule:', '')} at ${[...p.want][0]}`;
    const explained = await explainOpportunities([{ ...p.opportunity, ...(before ? { explanation: before } : {}) }], llm.adapter, { excerpt, model: llm.model });
    usage.input_tokens += explained.usage.prompt_tokens;
    usage.output_tokens += explained.usage.completion_tokens;
    asked += explained.explained;
    reused += explained.reused;
    model = explained.model ?? model;
    for (const f of explained.failed) failures.push({ reading, step: 'explanation', error: f.error });
    let o = explained.opportunities[0];
    if (withDebate && o.explanation) {
      const debated = await debateVerdicts([o], llm.adapter, { context: shown, model: llm.model, maxDebated: 1000, ...(debateAll ? { debatable: () => true } : {}) });
      usage.input_tokens += debated.usage.prompt_tokens;
      usage.output_tokens += debated.usage.completion_tokens;
      debate.debated += debated.debated;
      debate.reused += debated.reused;
      model = debated.model ?? model;
      for (const f of debated.failed) failures.push({ reading, step: 'debate', error: f.error });
      o = debated.opportunities[0];
    }
    if (o.explanation) saved[o.explanation.input_hash] = o.explanation;
    model = model ?? o.explanation?.model; // a reading kept from an earlier run names the model that wrote it
    for (const c of p.cases) {
      const read = o.explanation?.findings.find((f) => f.location === c.at);
      const first = read ? (read.debate?.first.verdict ?? read.verdict) : 'not_read';
      const final = read ? read.verdict : 'not_read';
      if (read?.debate) debate[read.debate.outcome]++;
      each.push({ repository: `${name}@${repo.commit.slice(0, 8)}`, rule: c.rule, at: c.at, label: c.label, first, ...(withDebate ? { final, ...(read?.debate ? { debate: read.debate.outcome } : {}) } : {}) });
    }
  });
  mkdirSync(dirname(readingsPath), { recursive: true });
  writeFileSync(readingsPath, JSON.stringify(saved, null, 1));
}
if (dryRun) process.exit(0);

const VERDICTS = ['confirmed', 'unclear', 'likely_false_positive', 'not_read'];
const LABELS = ['true_positive', 'false_positive', 'debatable'];
const matrix = (stage) => Object.fromEntries(LABELS.map((label) => [label, Object.fromEntries(VERDICTS.map((v) => [v, each.filter((e) => e.label === label && e[stage] === v).length]))]));
/** Of the readings of locations labeled true or false: right, wrong, abstained. */
const score = (m) => {
  const right = m.true_positive.confirmed + m.false_positive.likely_false_positive;
  const wrong = m.true_positive.likely_false_positive + m.false_positive.confirmed;
  const unclear = m.true_positive.unclear + m.false_positive.unclear;
  return { right, wrong, unclear, read: right + wrong + unclear };
};
each.sort((a, b) => a.repository.localeCompare(b.repository) || a.rule.localeCompare(b.rule) || a.at.localeCompare(b.at));
const first = matrix('first');
const final = withDebate ? matrix('final') : undefined;
const result = {
  measured_at: new Date().toISOString().slice(0, 10),
  product_commit: execFileSync('git', ['-C', ROOT, 'rev-parse', 'HEAD']).toString().trim(),
  model,
  cases: each.length,
  first_reading: { ...score(first), by_label: first },
  ...(final ? { after_debate: { ...score(final), by_label: final }, debate } : {}),
  // What this run asked the model: readings kept from an earlier run cost nothing again
  asked: { readings_written: asked, readings_reused: reused, ...usage },
  ...(failures.length > 0 ? { failures } : {}),
  each,
};

const row = (label, m) => `${label.padEnd(16)}${VERDICTS.map((v) => String(m[v]).padStart(v.length + 2)).join('')}`;
const print = (title, m) => {
  const s = score(m);
  console.log(`\n${title}: of ${s.read} readings of locations labeled true or false, ${s.right} right, ${s.wrong} wrong, ${s.unclear} unclear`);
  console.log(`${'label'.padEnd(16)}${VERDICTS.map((v) => v.padStart(v.length + 2)).join('')}`);
  for (const label of LABELS) console.log(row(label, m[label]));
};
print('First reading', first);
if (final) {
  print('After the debate', final);
  console.log(`debate: ${debate.debated} held, ${debate.reused} kept; ${debate.upheld} upheld, ${debate.changed} changed, ${debate.disputed} disputed, ${debate.unresolved} unresolved`);
}
for (const e of each) {
  const wrong = (v) => (e.label === 'true_positive' && v === 'likely_false_positive') || (e.label === 'false_positive' && v === 'confirmed');
  if (wrong(e.final ?? e.first)) console.log(`  wrong: ${e.rule} ${e.at} (${e.repository}) is a ${e.label.replace('_', ' ')}, read as ${e.final ?? e.first}`);
}
for (const f of failures) console.log(`  failed: ${f.reading} (${f.step}): ${f.error.slice(0, 200)}`);
console.log(`\nmodel ${model ?? 'none answered'}; ${asked} readings written, ${reused} reused; ${usage.input_tokens.toLocaleString('en')} input and ${usage.output_tokens.toLocaleString('en')} output tokens`);
if (out) {
  writeFileSync(resolve(out), `${JSON.stringify(result, null, 2)}\n`);
  console.log(`written ${out}`);
}
