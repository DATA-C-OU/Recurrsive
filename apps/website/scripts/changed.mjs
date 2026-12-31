#!/usr/bin/env node
/**
 * The day each page of the site last changed, kept with the site: a hash of
 * what every page says (its Markdown twin, as the build made it) and the day
 * that hash was first seen. A page whose words are as the record has them
 * keeps its day; one whose words moved gets today's. The sitemap, the
 * structured data, the twin and the page itself read the day from this
 * record (src/lib/changed.ts), so it is the day of the page's own words and
 * never the build's.
 *
 *   pnpm build && node apps/website/scripts/changed.mjs
 *
 * Run it after a change to what any page says (a rule's text, a reference
 * printed again, a page edited): a test holds the record to the pages, and
 * names those whose words moved while their day did not. `--check` writes
 * nothing and exits 1 when the record is behind.
 */

import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const SITE = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const BUILT = join(SITE, '.next/server/app');
const RECORD = join(SITE, 'src/data/changed.json');

/** Every built twin under a directory, by the page's address. */
function twinsUnder(dir) {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const at = join(dir, entry.name);
    if (entry.isDirectory()) return twinsUnder(at);
    return entry.name.endsWith('.body') ? [[`/${relative(join(BUILT, 'markdown'), at).replace(/\.body$/, '').split('\\').join('/')}`, at]] : [];
  });
}

/** A twin's words without the day it says it last changed: that day is of these words, and no part of them. */
function wordsOf(file) {
  const twin = readFileSync(file, 'utf8');
  const end = twin.indexOf('\n---\n', 4);
  return end < 0 ? twin : twin.slice(0, end).replace(/\nchanged: [^\n]*/, '') + twin.slice(end);
}

const home = join(BUILT, 'markdown.body');
if (!existsSync(home)) {
  console.error('The site is not built: pnpm build, then run this again.');
  process.exit(1);
}
const twins = [['/', home], ...twinsUnder(join(BUILT, 'markdown'))].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
const today = new Date().toISOString().slice(0, 10);
const before = existsSync(RECORD) ? JSON.parse(readFileSync(RECORD, 'utf8')) : { since: today, pages: {} };
const moved = [];
const pages = Object.fromEntries(twins.map(([path, file]) => {
  const hash = createHash('sha256').update(wordsOf(file)).digest('hex').slice(0, 16);
  const kept = before.pages[path];
  if (kept?.hash === hash) return [path, kept];
  moved.push(path);
  return [path, { hash, on: today }];
}));
const gone = Object.keys(before.pages).filter((path) => !(path in pages));

if (process.argv.includes('--check')) {
  if (moved.length + gone.length > 0) {
    console.error(`The record of when pages changed is behind: ${[...moved, ...gone].join(', ')}. Run node apps/website/scripts/changed.mjs after pnpm build.`);
    process.exit(1);
  }
  console.log(`${twins.length} pages, each as the record has it.`);
} else {
  // A page a line, in the order of their addresses: a change to the record reads as the pages that changed
  const lines = Object.entries(pages).map(([path, kept]) => `  ${JSON.stringify(path)}: ${JSON.stringify(kept)}`);
  writeFileSync(RECORD, `{\n "since": ${JSON.stringify(before.since)},\n "pages": {\n${lines.join(',\n')}\n }\n}\n`);
  console.log(`${twins.length} pages; ${moved.length} changed and are dated ${today}${gone.length > 0 ? `; ${gone.length} no longer there` : ''} → ${relative(process.cwd(), RECORD)}`);
}
