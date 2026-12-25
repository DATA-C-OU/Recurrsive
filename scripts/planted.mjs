#!/usr/bin/env node
/**
 * What the rules find of flaws somebody planted: every flaw listed in
 * evaluation/planted/flaws.json (public training projects at pinned
 * commits, listed from their own documentation), and whether the rule that
 * names it has a finding there now, within three lines.
 *
 *   node scripts/planted.mjs [--out evaluation/planted/results.json] [--cache <dir>] [--build <dir>]
 *
 * precision.mjs says how right the rules are about what they report; this
 * says how much of what is there they report. The code is planted to be
 * found, so the figure is about these flaws and not a rate for real code.
 * For each language it also says what was found in the projects nobody had
 * looked at while its rules were built, when they were first run on them,
 * and whether a rule says something of a place that is known to be safe.
 * `--build` measures another checkout of this repository, built, for a
 * comparison. The projects are read and never run. Needs git, the network,
 * and `pnpm --filter @recurrsive/engine... build` first.
 */

import { readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { checkout } from './corpus.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const flag = (name) => (args.includes(name) ? args[args.indexOf(name) + 1] : undefined);
const cache = resolve(flag('--cache') ?? join(tmpdir(), 'recurrsive-precision'));
const build = resolve(flag('--build') ?? ROOT);
const out = flag('--out');

const { analyzeProject } = await import(pathToFileURL(join(build, 'packages/engine/dist/index.js')).href);
const { repositories, held_out_first_run: firstRun } = JSON.parse(readFileSync(join(ROOT, 'evaluation/planted/flaws.json'), 'utf8'));

const results = [];
for (const { url, commit, language, held_out, flaws, safe = [] } of repositories) {
  const { findings } = await analyzeProject(await checkout(cache, url, commit), { gitHistory: false });
  const reported = findings.flatMap((f) => (f.locations ?? []).map((l) => ({ rule: f.metadata?.rule_id, file: l.file, line: l.start_line, severity: f.severity })));
  const at = (rule, { file, line }) => reported.find((r) => r.rule === rule && r.file === file && (line === undefined || Math.abs(r.line - line) <= 3));
  results.push({
    url, commit, language, held_out,
    flaws: flaws.map((flaw) => {
      const hit = at(flaw.expects, flaw);
      return { ...flaw, found: hit !== undefined, ...(hit ? { severity: hit.severity } : {}) };
    }),
    ...(safe.length > 0 ? { safe: safe.map((place) => ({ ...place, reported: at(place.rule, place) !== undefined })) } : {}),
  });
}

const all = results.flatMap((r) => r.flaws);
const byRule = {};
for (const f of all) {
  const of = (byRule[f.expects] ??= { found: 0, planted: 0 });
  of.planted += 1;
  if (f.found) of.found += 1;
}
for (const r of results) {
  console.log(`${r.url.split('/').slice(-2).join('/')}: ${r.flaws.filter((f) => f.found).length} of ${r.flaws.length}`);
  for (const f of r.flaws) if (!f.found) console.log(`  missed  ${f.file}:${f.line}  ${f.flaw}`);
  for (const s of r.safe ?? []) if (s.reported) console.log(`  wrong   ${s.file}${s.line === undefined ? '' : `:${s.line}`}  ${s.rule}, where it is safe: ${s.why}`);
}
for (const [rule, { found, planted }] of Object.entries(byRule)) console.log(`${rule}: ${found} of ${planted}`);
const count = (flaws) => ({ found: flaws.filter((f) => f.found).length, planted: flaws.length });
const byLanguage = {};
for (const language of new Set(results.map((r) => r.language))) {
  const own = results.filter((r) => r.language === language);
  const heldOut = count(own.filter((r) => r.held_out).flatMap((r) => r.flaws));
  byLanguage[language] = { ...count(own.flatMap((r) => r.flaws)), held_out: { ...heldOut, found_at_first_run: firstRun[language].found } };
  console.log(`${language}: ${byLanguage[language].found} of ${byLanguage[language].planted}; in the projects held out while its rules were built ${heldOut.found} of ${heldOut.planted} (${firstRun[language].found} when first run on them)`);
}
const total = count(all);
const places = results.flatMap((r) => r.safe ?? []);
const safe = { places: places.length, reported: places.filter((p) => p.reported).length };
console.log(`${total.found} of ${total.planted} planted flaws found; ${safe.reported} of ${safe.places} places known to be safe reported`);
if (out) writeFileSync(resolve(out), `${JSON.stringify({ ...total, safe, by_language: byLanguage, by_rule: byRule, repositories: results }, null, 2)}\n`);
