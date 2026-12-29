/**
 * The examples of evaluation/examples: read, and checked by the rules.
 *
 * A file is Markdown that reads as such. `## Python` starts a part; in it, a
 * line that ends in a colon says what the block under it is:
 *
 *   As found, in `src/a.py`:            what the rule finds
 *   As advised:                         the same file, done as the rule says
 *   As advised, in `src/b.py`:          another file it takes
 *   Beside it, `setup.cfg`:             there in both, and shown to nobody (`src/part-{1..20}.ts` is twenty files)
 *   Before the fix, `src/a.py`:         what the history began with, for a rule that reads it
 *   Later:                              what the history says once it is settled, for what only time shows
 *
 * and `As advised, `src/c.py` is gone.` stands alone. The history is a block
 * of `history`: `Ana, 12 commits, the last 5 days ago: feat: prices`, a week
 * apart, with the files they touch under it; the one under `Later` begins
 * with how much later that is (`100 days later`). A line of a file that says
 * `… 1,500 lines more` stands for as many.
 */

import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

const LABEL = /^(As found|As advised|Beside it|Before the fix|Later)(?:, (?:in )?`([^`]+)`)?:$/;
const GONE = /^As advised, `([^`]+)` is gone\.$/;

/** The parts of an example's file. Throws for a line it cannot read: an example nobody checks is worse than none. */
export function readExamples(text, name) {
  const parts = [];
  let part; let label; let block;
  for (const [i, line] of text.split('\n').entries()) {
    const bad = (why) => { throw new Error(`${name}:${i + 1}: ${why}`); };
    if (block) {
      if (line === '```') { block.into.push({ ...(block.path ? { file: block.path } : {}), code: block.lines.join('\n') }); block = undefined; } else block.lines.push(line);
      continue;
    }
    const heading = /^## (.+)$/.exec(line)?.[1];
    if (heading) { parts.push(part = { language: heading, found: [], advised: [], beside: [], before: [], later: [], history: [], gone: [] }); label = undefined; continue; }
    const opens = /^```(\w*)$/.exec(line);
    if (opens) {
      if (!part) bad('a block before any part');
      if (opens[1] === 'history') { block = { into: label?.into === part.later ? part.later : part.history, lines: [] }; continue; }
      if (!label) bad('a block that nothing says the place of');
      block = { into: label.into, path: label.path, lines: [] };
      continue;
    }
    const said = LABEL.exec(line); const gone = GONE.exec(line);
    if (gone) part.gone.push(gone[1]);
    if (!said) continue;
    const [, what, path] = said;
    const into = { 'As found': part.found, 'As advised': part.advised, 'Beside it': part.beside, 'Before the fix': part.before, Later: part.later }[what];
    label = { into, path: path ?? (what === 'As advised' ? part.found.at(-1)?.file : undefined) };
    if (what !== 'Later' && !label.path) bad(`${what} names no file`);
  }
  if (block) throw new Error(`${name}: a block that is not closed`);
  for (const p of parts) {
    if (p.found.length === 0) throw new Error(`${name}: ${p.language} shows nothing as found`);
    for (const file of p.gone) p.advised.push({ file, code: null });
    if (p.advised.length === 0 && p.later.length === 0) throw new Error(`${name}: ${p.language} says nothing of how it is settled`);
  }
  return parts;
}

/** What a project has at the least, so that an example need not say it. */
const MANIFEST = {
  TypeScript: { 'package.json': '{ "name": "example", "version": "1.0.0", "private": true, "type": "module" }\n' },
  Python: { 'requirements.txt': '' },
  Go: { 'go.mod': 'module example.com/shop\n\ngo 1.24\n' },
};

const DAY = 86_400_000;

/** What the lines of a history say: who, how many commits, until when, of what. */
function commitsIn(text) {
  const all = [];
  for (const line of (text ?? '').split('\n')) {
    const said = /^(\w+), (\d+) commits?, the last (\d+) days? ago: (.+)$/.exec(line);
    if (said) all.push({ who: said[1], times: Number(said[2]), days: Number(said[3]), subject: said[4], files: [] });
    else if (/^ {2}\S/.test(line)) all.at(-1).files.push(...severalOf({ file: line.trim(), code: '' }).map((f) => f.file));
    else if (line.trim() && !/^\d+ days later$/.test(line)) throw new Error(`not a line of a history: ${line}`);
  }
  return all.flatMap((c) => Array.from({ length: c.times }, (_, n) => ({ ...c, days: c.days + 7 * n })));
}

/** A line that stands for many, written out. */
const whole = (code) => code.replace(/^(\s*(?:\/\/|#)) … ([\d,]+) lines more$/gm, (_, mark, n) => Array.from({ length: Number(n.replace(',', '')) }, (__, i) => `${mark} ${i + 1}`).join('\n'));

function repository(example, files, later) {
  const root = mkdtempSync(join(tmpdir(), 'example-'));
  const git = (args, env = {}) => execFileSync('git', args, { cwd: root, stdio: 'pipe', env: { ...process.env, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_SYSTEM: '/dev/null', ...env } });
  const put = (path, code) => { mkdirSync(dirname(join(root, path)), { recursive: true }); writeFileSync(join(root, path), `${whole(code)}\n`); };
  const commit = (who, daysAgo, subject) => {
    const at = new Date(Date.now() - daysAgo * DAY).toISOString(); const mail = `${who.toLowerCase()}@example.com`;
    git(['add', '--all']);
    git(['-c', 'commit.gpgsign=false', 'commit', '--quiet', '--allow-empty', '-m', subject], { GIT_AUTHOR_NAME: who, GIT_AUTHOR_EMAIL: mail, GIT_COMMITTER_NAME: who, GIT_COMMITTER_EMAIL: mail, GIT_AUTHOR_DATE: at, GIT_COMMITTER_DATE: at });
  };
  git(['init', '--quiet', '--initial-branch=main']);
  const last = new Map(files.map((f) => [f.file, f.code]));
  const passed = Number(/^(\d+) days later$/m.exec(later ?? '')?.[1] ?? 0);
  const history = [...commitsIn(example.history[0]?.code).map((c) => ({ ...c, days: c.days + passed })), ...commitsIn(later)].sort((a, b) => b.days - a.days);
  if (example.before.length > 0) {
    for (const [path, code] of last) put(path, code);
    for (const { file, code } of example.before) put(file, code);
    commit('Ana', (history[0]?.days ?? 0) + 7, 'feat: the first version');
  }
  // Each commit leaves its files as they are now, or with a line of its own under them: what a history is made of
  for (const [n, c] of history.entries()) {
    for (const path of c.files) put(path, example.before.some((b) => b.file === path) ? last.get(path) : `${last.get(path) ?? ''}\n${/\.(py|toml|ya?ml)$/.test(path) ? '#' : '//'} ${n + 1}`);
    commit(c.who, c.days, c.subject);
  }
  for (const [path, code] of last) put(path, code);
  commit('Ana', 0, 'chore: as it is');
  return root;
}

/** The advisory every example of a vulnerable package is about: the one GitHub publishes for lodash 4.17.20. */
const ADVISORY = { id: 'GHSA-35jh-r3h4-6jhm', aliases: ['CVE-2021-23337'], ecosystem: 'npm', package: 'lodash', version: '4.17.20', summary: 'Command Injection in lodash', severity: 'high', fixedIn: '4.17.21', ranges: [{ introduced: '0', fixed: '4.17.21' }], url: 'https://osv.dev/vulnerability/GHSA-35jh-r3h4-6jhm' };
const advisories = { name: 'osv.dev', lookup: async (packages) => packages.filter((p) => p.name === ADVISORY.package && p.version === ADVISORY.version).map(() => ADVISORY) };

/** The packages an example's code imports, declared: which are is what two rules are about, and their examples bring a manifest of their own. */
function declared(example) {
  const code = [...example.found, ...example.advised].map((f) => f.code ?? '').join('\n');
  const names = new Set([...code.matchAll(/(?:from|import) '((?:@[\w.-]+\/)?[a-z][\w.-]*)[^']*'/g)].map((m) => m[1]).filter((n) => !n.startsWith('node:')));
  return names.size === 0 ? {} : { 'package.json': JSON.stringify({ name: 'example', version: '1.0.0', private: true, type: 'module', dependencies: Object.fromEntries([...names].sort().map((n) => [n, '1.0.0'])) }) };
}

async function rulesFinding(analyzeProject, example, files, later) {
  const root = repository(example, files.flatMap(severalOf), later);
  try {
    const run = await analyzeProject(root, { vulnerabilities: advisories });
    return { found: new Map(run.findings.map((f) => [f.metadata.rule_id, f.description.split('\n')[0]])), unread: run.facts.stats.parseErrors };
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

/** `src/part-{1..20}.ts` is twenty files, each with its number where `{n}` stands. */
function severalOf({ file, code }) {
  const range = /\{(\d+)\.\.(\d+)\}/.exec(file);
  if (!range) return [{ file, code }];
  return Array.from({ length: Number(range[2]) - Number(range[1]) + 1 }, (_, i) => ({ file: file.replace(range[0], String(Number(range[1]) + i)), code: code.replaceAll('{n}', String(Number(range[1]) + i)) }));
}

/** The lines of two texts as a diff's: what both have, what only the first has, what only the second has, in the order a person reads a change. */
function changeOf(before, after) {
  const [a, b] = [before, after].map((text) => (text === null ? [] : text.split('\n')));
  // A line further in, or out, is the same line: what changed is what stands around it
  const alike = (x, y) => x.trim() === y.trim();
  // How many lines the rest of each has in common, from every place in both
  const common = Array.from({ length: a.length + 1 }, () => new Array(b.length + 1).fill(0));
  for (let i = a.length - 1; i >= 0; i--) for (let j = b.length - 1; j >= 0; j--) common[i][j] = alike(a[i], b[j]) ? common[i + 1][j + 1] + 1 : Math.max(common[i + 1][j], common[i][j + 1]);
  const out = [];
  for (let i = 0, j = 0; i < a.length || j < b.length;) {
    if (i < a.length && j < b.length && alike(a[i], b[j])) { out.push(` ${b[j]}`); i++; j++; } else if (i < a.length && (j >= b.length || common[i + 1][j] >= common[i][j + 1])) out.push(`-${a[i++]}`);
    else out.push(`+${b[j++]}`);
  }
  // Written anew rather than changed: one after the other, not line by line
  const same = out.filter((l) => l[0] === ' ' && l.trim() !== '').length;
  if (a.length > 0 && b.length > 0 && same * 3 < Math.min(a.length, b.length)) return [...a.map((l) => `-${l}`), ...b.map((l) => `+${l}`)].join('\n');
  return out.join('\n');
}

/** An example as the product keeps it: each file once, as the change from what is found to what is advised. */
export function shownExample({ language, found, advised, history, later }) {
  const after = new Map(advised.map((f) => [f.file, f.code]));
  const files = [
    ...found.map(({ file, code }) => ({ file, change: changeOf(code, after.has(file) ? after.get(file) : code) })),
    ...advised.filter((f) => !found.some((b) => b.file === f.file)).map(({ file, code }) => ({ file, change: changeOf(null, code) })),
  ];
  return { language, files, ...(history.length > 0 ? { history: history[0].code } : {}), ...(later.length > 0 ? { later: later[0].code } : {}) };
}

/**
 * What is wrong with an example, by the rules themselves; nothing when it is right.
 *
 * @param analyzeProject - The engine's own, built or not.
 */
export async function checkExample(rule, example, analyzeProject) {
  const beside = [...Object.entries({ ...(MANIFEST[example.language] ?? {}), ...(example.language === 'TypeScript' ? declared(example) : {}) }).filter(([file]) => ![...example.found, ...example.beside].some((f) => f.file === file)).map(([file, code]) => ({ file, code })), ...example.beside];
  const before = await rulesFinding(analyzeProject, example, [...beside, ...example.found]);
  const problems = [];
  if (before.unread.length > 0) problems.push(`does not parse as found: ${before.unread.map((e) => e.file ?? e).join(', ')}`);
  if (!before.found.has(rule)) problems.push('the rule does not find it as found');
  const changed = new Map(example.advised.map((f) => [f.file, f.code]));
  const after = await rulesFinding(analyzeProject, example, [...beside, ...example.found].filter((f) => !changed.has(f.file)).concat(example.advised.filter((f) => f.code !== null)), example.later[0]?.code);
  if (after.unread.length > 0) problems.push(`does not parse as advised: ${after.unread.map((e) => e.file ?? e).join(', ')}`);
  if (after.found.has(rule)) problems.push(`the rule still finds it as advised: ${after.found.get(rule)}`);
  for (const [other, says] of after.found) if (other !== rule && !before.found.has(other)) problems.push(`as advised, ${other} finds something new: ${says}`);
  return problems;
}

/** The module the product reads its examples from. */
export const writtenExamples = (byRule) => `/**
 * What each rule finds and the same code done as it advises, as
 * evaluation/examples has them and scripts/examples.mjs checked them with the
 * rules themselves. Written by that script: change the examples, not this.
 */

import type { RuleExample } from '#core';
import { PRODUCT } from './product.mjs';

export const EXAMPLES: Readonly<Record<string, readonly RuleExample[]>> = ${JSON.stringify(byRule, null, 2)};
`;
