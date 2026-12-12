#!/usr/bin/env node
/**
 * Record a judge's labels of a draw (scripts/precision-sample.mjs) in the
 * corpus, as they were given: nothing is corrected first.
 *
 *   node scripts/precision-record.mjs <sample.json> <labels.json> --audit <YYYY-MM-DD>
 *
 * The labels file is an array with one entry for each drawn location, in the
 * draw's order: { rule, file, line, label, reason }. Refused unless every
 * drawn location is labelled, in order, with true_positive, false_positive or
 * debatable and a reason: a draw recorded in part would be a draw someone
 * chose. The repository is added to evaluation/precision/labels.json under
 * its commit with the audit's date, how the locations were drawn and how many
 * each rule reported (what the weighted figure needs).
 */

import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const CORPUS = join(ROOT, 'evaluation/precision/labels.json');
const args = process.argv.slice(2);
const flag = (name) => (args.includes(name) ? args[args.indexOf(name) + 1] : undefined);
const [sampleFile, labelsFile] = args.filter((a, i) => !a.startsWith('--') && !(args[i - 1] ?? '').startsWith('--'));
const audit = flag('--audit');
const fail = (message) => {
  console.error(message);
  process.exit(2);
};
if (!sampleFile || !labelsFile || !/^\d{4}-\d{2}-\d{2}$/.test(audit ?? '')) fail('Usage: node scripts/precision-record.mjs <sample.json> <labels.json> --audit <YYYY-MM-DD>');

const draw = JSON.parse(readFileSync(resolve(sampleFile), 'utf8'));
const labels = JSON.parse(readFileSync(resolve(labelsFile), 'utf8'));
const KINDS = ['true_positive', 'false_positive', 'debatable'];

if (!Array.isArray(labels) || labels.length !== draw.sample.length) fail(`The draw has ${draw.sample.length} locations and the labels file ${Array.isArray(labels) ? labels.length : 'no'} entries: every drawn location is labelled, or none is recorded.`);
for (const [i, drawn] of draw.sample.entries()) {
  const given = labels[i];
  const where = `${drawn.rule} ${drawn.file}:${drawn.line}`;
  if (given.rule !== drawn.rule || given.file !== drawn.file || given.line !== drawn.line) fail(`Entry ${i + 1} labels ${given.rule} ${given.file}:${given.line}, but the draw's is ${where}.`);
  if (!KINDS.includes(given.label)) fail(`${where}: the label is "${given.label}", not one of ${KINDS.join(', ')}.`);
  if (typeof given.reason !== 'string' || given.reason.trim().length === 0) fail(`${where}: no reason.`);
}

const corpus = JSON.parse(readFileSync(CORPUS, 'utf8'));
if (corpus.repositories.some((r) => r.url === draw.url && r.commit === draw.commit)) fail(`${draw.url} at ${draw.commit.slice(0, 12)} is already in the corpus.`);

const reported = {};
for (const drawn of draw.sample) reported[drawn.rule] = drawn.reported_by_rule;
corpus.repositories.push({
  url: draw.url,
  commit: draw.commit,
  audit,
  drawn: `the first ${draw.per_rule} locations of each rule, in file and line order, of ${draw.locations} reported (scripts/precision-sample.mjs)`,
  reported,
  labels: labels.map(({ rule, file, line, label, reason }) => ({ rule, file, line, label, reason: reason.trim() })),
});
writeFileSync(CORPUS, `${JSON.stringify(corpus, null, 2)}\n`);
const count = (kind) => labels.filter((l) => l.label === kind).length;
console.log(`recorded ${draw.url} @ ${draw.commit.slice(0, 12)} under the audit of ${audit}: ${count('true_positive')} true, ${count('false_positive')} false, ${count('debatable')} debatable`);
