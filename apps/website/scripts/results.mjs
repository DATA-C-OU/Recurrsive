#!/usr/bin/env node
/**
 * What the site shows of the product, made by the product: the analysis of a
 * public training project with the code of every place it found, a fix made
 * there and what `change` says of it, and how long the analysis of
 * projects of several sizes takes and how short their lists are. The rules
 * and the other references are printed by references.mjs.
 *
 *   pnpm build && node apps/website/scripts/results.mjs
 *
 * Needs git and the network (it clones the projects at the commits named
 * here), and what the last audit of precision gave (evaluation/precision).
 * Writes src/data/results.json and public/example/report.html; a test
 * holds the rules in them to the analyzers, so a rule that changes asks for
 * this to be run again. The projects are training material, deliberately vulnerable, and the product
 * itself: a finding about anybody else's code is not ours to publish.
 */

import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir, cpus } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ANALYZER_DEFINITIONS } from '../../../packages/analyzers/dist/index.js';
import { describeGateVerdict } from '../../../packages/engine/dist/index.js';
import { placeShown } from '../../../packages/core/dist/index.js';
import { codeLanguageOf } from '../../dashboard/src/lib/code-language.ts';
import { highlightLines } from '../../dashboard/src/lib/highlight.ts';
import { PRODUCT } from '../../../packages/core/src/product.ts';

const SITE = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const ROOT = resolve(SITE, '../..');
const CLI = join(ROOT, 'apps/cli/dist/bin.js');
const WORK = mkdtempSync(join(tmpdir(), 'results-'));

const EXAMPLE = { name: 'OWASP NodeGoat', what: 'a web application made to teach security', language: 'JavaScript', repository: 'https://github.com/OWASP/NodeGoat', commit: 'c5cb68a7084e4ae7dcc60e6a98768720a81841e8' };
const PROJECTS = [
  EXAMPLE,
  { name: 'OWASP Juice Shop', what: 'the largest of these training projects', language: 'TypeScript', repository: 'https://github.com/juice-shop/juice-shop', commit: '2ce4a9b3f6ea' },
  { name: 'PyGoat', what: 'the same for Django', language: 'Python', repository: 'https://github.com/adeyosemanputra/pygoat', commit: 'ade9cd1f918e' },
  { name: 'Go Test Bench', what: 'planted flaws in five Go web frameworks', language: 'Go', repository: 'https://github.com/Contrast-Security-OSS/go-test-bench', commit: '924457008232' },
  { name: PRODUCT.name, what: 'this product, by itself', language: 'TypeScript', repository: PRODUCT.source, commit: execFileSync('git', ['rev-parse', 'origin/main'], { cwd: ROOT, encoding: 'utf8' }).trim() },
];

const git = (cwd, ...args) => execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
/** The CLI as a person runs it, without colors; an exit code that says "the gate fails" is an answer, not a fault. */
function cli(cwd, ...args) {
  try {
    return execFileSync(process.execPath, [CLI, ...args], { cwd, encoding: 'utf8', env: { ...process.env, NO_COLOR: '1' }, stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 1 << 28 });
  } catch (err) {
    if (err.status === 2 && err.stdout) return err.stdout;
    throw err;
  }
}

function checkout(project) {
  const dir = join(WORK, project.repository.split('/').at(-1).toLowerCase());
  // With its history: rules read it. The product's own is taken from here, where its latest commit is
  git(WORK, 'clone', '--quiet', project.name === PRODUCT.name ? ROOT : project.repository, dir);
  git(dir, 'checkout', '--quiet', project.commit);
  return dir;
}

/** The lines of a place as the product draws them: each in its colored pieces, those pointed at marked. */
function drawn(place, address) {
  const { code, about, file, start_line: from, end_line: to = from, marks = [{ from, to }] } = place;
  // A file of no language that is colored (a key, a license) is drawn as it is
  const language = codeLanguageOf(file);
  const pieces = code && language ? highlightLines(code.lines.map((l) => l.text), language) : [];
  return {
    file,
    name: placeShown(place).name,
    ...(about ? { about } : { marks }),
    ...(about?.kind === 'missing' || about?.kind === 'project' ? {} : { url: `${address}/${file}${about ? '' : `#L${from}${to > from ? `-L${to}` : ''}`}` }),
    ...(code ? { lines: code.lines.map((l, i) => ({ n: l.n, pieces: pieces[i] ?? [{ text: l.text }] })) } : {}),
    ...(code?.gap ? { gap: code.gap } : {}),
    ...(place.severity ? { severity: place.severity } : {}),
  };
}

/** One analysis, timed as its reader would time it, and its report as data. */
function analyzed(project) {
  const dir = checkout(project);
  const started = process.hrtime.bigint();
  cli(dir, 'analyze', '.', ...(project === EXAMPLE ? ['--format', 'html'] : []));
  const seconds = Number(process.hrtime.bigint() - started) / 1e9;
  const report = JSON.parse(cli(dir, 'report', '--format', 'json'));
  const { name, what, language, repository, commit } = project;
  // What each thing to do is made of, in their order: the picture of a list is drawn from it
  const holds = report.opportunities.open.map((o) => ({ title: o.title, severity: o.severity, findings: o.case_count }));
  const held = holds.reduce((sum, o) => sum + o.findings, 0);
  if (held !== report.findings.total) throw new Error(`${name}: its opportunities hold ${held} findings of ${report.findings.total}`);
  return {
    dir, report,
    row: {
      name, what, language, repository, commit: commit.slice(0, 10),
      files: git(dir, 'ls-files').trim().split('\n').length,
      lines: report.coverage.product_lines, seconds: Math.round(seconds * 10) / 10,
      findings: report.findings.total, opportunities: report.opportunities.open.length, holds,
    },
  };
}

/** A fix a person would make first: three `eval` of what a form sent, each to the number it was meant to be. */
function fixed(dir) {
  const file = 'app/routes/contributions.js';
  const before = readFileSync(join(dir, file), 'utf8');
  const after = before.replace(/= eval\((req\.body\.(?:preTax|afterTax|roth))\)/g, '= Number($1)');
  writeFileSync(join(dir, file), after);
  const [from, to] = [before.split('\n'), after.split('\n')];
  const changed = from.flatMap((l, i) => (l === to[i] ? [] : [i]));
  if (changed.length !== 3) throw new Error(`The fix changes ${changed.length} lines of ${file}, not the 3 it is meant to`);
  const draw = (lines, at, kind) => { const p = highlightLines(at.map((i) => lines[i]), 'javascript'); return at.map((i, k) => ({ n: i + 1, is: kind, pieces: p[k] })); };
  const said = cli(dir, 'change');
  // From the first thing it found of the change: before it stand the banner and what was compared
  const text = said.slice(said.indexOf('── Fixed')).trim();
  if (!/introduces no finding and fixes 1 finding/.test(text)) throw new Error(`The fix is not seen as one:\n${said}`);
  return { file, diff: [...draw(from, changed, 'removed'), ...draw(to, changed, 'added')], says: text };
}

try {
  if (!existsSync(CLI)) throw new Error('Build first: pnpm build');
  const runs = PROJECTS.map((p) => analyzed(p));
  const [{ dir, report }] = runs;
  const address = `${EXAMPLE.repository}/blob/${EXAMPLE.commit}`;
  const ruleOf = (o) => ANALYZER_DEFINITIONS.flatMap((a) => a.rules).find((r) => o.validation.includes(`${r.id}: 0 occurrences`));
  const opportunities = report.opportunities.open.map((o) => {
    const rule = ruleOf(o);
    if (!rule) throw new Error(`No rule is known for "${o.title}"`);
    return {
      id: o.id, title: o.title, rule: rule.id, severity: o.severity, category: o.category, confidence: o.confidence,
      rank: o.ranking.rank, formula: o.ranking.formula, hours: o.effort.hours,
      why: o.impact.summary, fix: o.recommendation, found: o.case_count,
      cases: o.cases.map((c) => ({ statement: c.statement, places: c.locations.map((l) => drawn(l, address)) })),
    };
  });
  const next = cli(dir, 'next');
  mkdirSync(join(SITE, 'public/example'), { recursive: true });
  writeFileSync(join(SITE, 'public/example/report.html'), readFileSync(join(dir, `${PRODUCT.folder}/reports/analysis-report.html`)));
  const example = {
    project: EXAMPLE, analyzed_at: report.analyzed_at, findings: report.findings.total, rules: report.coverage.rules.run,
    left_out: [...report.coverage.not_run, ...report.coverage.not_asked].map(({ rule_id, reason }) => ({ rule: rule_id, reason })),
    // The sentence every surface says, after its first words: why it fails, or what it holds where it is when it passes
    gate: { verdict: report.gate.verdict, says: describeGateVerdict(report.gate).replace(/^The gate (fails|passes)[:,.] ?/, '') },
    // The one thing to do next: up to the first section under it, whichever that is
    next: next.slice(next.indexOf('── Do This Next'), next.indexOf('\n── ', next.indexOf('── Do This Next') + 1)).trimEnd(),
    opportunities, fixed: fixed(dir),
  };
  // What reviewers said of findings on code the rules had never run on: the last audit, as its labels were given
  const audits = JSON.parse(readFileSync(join(ROOT, 'evaluation/precision/results.json'), 'utf8')).audits;
  const last = audits.at(-1);
  const { true_positive: held, false_positive: wrong, debatable } = last.when_labelled;
  const results = {
    // and what became of them: the false ones the rules no longer report, and the true ones lost with them
    reviewed: { projects: last.commits.length, findings: held + wrong + debatable, held, wrong, debatable, corrected: last.now.false_positives_removed, lost: last.now.true_positives_missed },
    made: { on: report.analyzed_at.slice(0, 10), by: PROJECTS.at(-1).commit.slice(0, 10), cores: cpus().length },
    example, projects: runs.map((r) => r.row).sort((a, b) => a.lines - b.lines),
  };
  mkdirSync(join(SITE, 'src/data'), { recursive: true });
  writeFileSync(join(SITE, 'src/data/results.json'), `${JSON.stringify(results, null, 1)}\n`);
  for (const r of results.projects) console.log(`${r.name}: ${r.files} files, ${r.lines} lines of product code, ${r.seconds} s, ${r.findings} findings, ${r.opportunities} opportunities`);
} finally {
  rmSync(WORK, { recursive: true, force: true });
}
