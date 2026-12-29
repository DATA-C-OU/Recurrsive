#!/usr/bin/env node
/**
 * Give the product another name, everywhere at once.
 *
 *   node scripts/rename.mjs --name "Another Name" [--domain another.com] [--repository owner/another]
 *                           [--company "Another Company"] [--id another] [--dry]
 *
 * Code reads the name from packages/core/src/product.ts. What cannot read it
 * (documents, manifests, workflows, compose files, generated references) is rewritten here from the same definition, and so is
 * the definition. What is not said stays as it is, the one word it goes by
 * (`--id`) following from the name. Records (the changelog, the roadmap,
 * dated reviews) keep the name they were written with. It changes files and
 * nothing else; docs/BRAND.md, "Another name", has what comes after.
 */
import { execFileSync } from 'node:child_process';
import { readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { PRODUCT, productOf } from './lib/product.mjs';
import { isRecord, renaming } from './lib/rename.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const DEFINITION = 'packages/core/src/product.ts';
const text = { type: 'string' };
const { values: said } = parseArgs({ options: { name: text, company: text, domain: text, repository: text, id: text, dry: { type: 'boolean', default: false } } });

const problem = !said.name?.trim() ? 'Say the name: --name "Another Name".'
  : said.id !== undefined && !/^[a-z][a-z0-9]*$/.test(said.id) ? '--id is one word of small letters and digits: it is a command, a folder and the start of every setting.'
    : said.domain !== undefined && !/^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(said.domain) ? '--domain is a host, without https://.'
      : said.repository !== undefined && !/^[\w.-]+\/[\w.-]+$/.test(said.repository) ? '--repository is owner/name on GitHub.' : null;
if (problem) {
  console.error(problem);
  process.exit(1);
}

const next = productOf({ company: PRODUCT.company, domain: PRODUCT.domain, repository: PRODUCT.repository, ...Object.fromEntries(Object.entries(said).filter(([key]) => key !== 'dry')) });
const renamed = renaming(PRODUCT, next);
const changed = [];
const moved = [];
for (const file of execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard', '-z'], { cwd: ROOT, encoding: 'utf8' }).split('\0').filter(Boolean)) {
  if (isRecord(file)) continue;
  const was = readFileSync(join(ROOT, file));
  if (was.includes(0)) continue;
  let now = renamed(was.toString('utf8'));
  if (file === DEFINITION && said.id !== undefined && next.id !== productOf({ ...next, id: undefined }).id) now = now.replace(/^( {2}repository: .*\n)(?: {2}id: .*\n)?(?=\}\);)/m, `$1  id: '${next.id}',\n`);
  if (now !== was.toString('utf8')) {
    changed.push(file);
    if (!said.dry) writeFileSync(join(ROOT, file), now);
  }
  const place = renamed(file);
  if (place !== file) {
    moved.push(`${file} → ${place}`);
    if (!said.dry) renameSync(join(ROOT, file), join(ROOT, place));
  }
}

console.log(`${PRODUCT.name} → ${next.name}: ${changed.length} files${said.dry ? ' would change' : ' changed'}${moved.length ? `, ${moved.length} with another name (${moved.join(', ')})` : ''}.`);
console.log(`It goes by ${next.id}: the command, the folder ${next.folder}, the packages ${next.scope}/…, settings that start with ${next.settings}.`);
if (!said.dry) console.log('Next: pnpm install, the gate, then docs/BRAND.md, "Another name".');
