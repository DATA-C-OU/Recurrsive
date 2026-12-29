/**
 * Whether the makers of the other tools still say what the comparison says
 * they do: reads each page an answer in src/data/alternatives.json rests on,
 * and looks for the words that were quoted from it. By hand, before the pages
 * are read again and `read_on` moves:
 *
 *   node apps/website/scripts/alternatives.mjs [<tool id> …]
 *
 * (behind a proxy: NODE_USE_ENV_PROXY=1). A quote that is gone is listed with
 * the question it answers, and the command fails. A page that does not answer
 * is said apart: it proves nothing either way, so a person looks at it.
 */

import { readFileSync } from 'node:fs';

const { read_on, tools } = JSON.parse(readFileSync(new URL('../src/data/alternatives.json', import.meta.url), 'utf8'));
const only = process.argv.slice(2);
const unknown = only.filter((id) => !tools.some((t) => t.id === id));
if (unknown.length > 0) {
  console.error(`No tool is called ${unknown.join(', ')}. There are: ${tools.map((t) => t.id).join(', ')}.`);
  process.exit(2);
}

const NAMED = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', rsquo: "'", lsquo: "'", ldquo: '"', rdquo: '"', ndash: '-', mdash: '-', euro: '€' };
/** The letters and digits alone: how a page sets its words says nothing of what they are. */
const bare = (words) => words
  .replace(/<(script|style)\b[^>]*>[^]*?<\/\1>/gi, ' ')
  .replace(/<[^>]*>/g, ' ')
  .replace(/&(?:#(\d+)|#x([0-9a-f]+)|(\w+));/gi, (whole, dec, hex, name) => (dec ? String.fromCodePoint(Number(dec)) : hex ? String.fromCodePoint(Number.parseInt(hex, 16)) : NAMED[name] ?? whole))
  .toLowerCase().replace(/[^\p{L}\p{N}€$%]+/gu, '');

/** Every place that is quoted, by its page. */
const pages = new Map();
for (const tool of tools) {
  if (only.length > 0 && !only.includes(tool.id)) continue;
  const said = [...Object.entries(tool.answers).flatMap(([question, a]) => a.from.map((s) => ({ ...s, question }))), ...tool.better.map((b) => ({ ...b, question: 'better' }))];
  for (const { url, quote, question } of said) pages.set(url, [...(pages.get(url) ?? []), { tool: tool.id, question, quote }]);
}

const gone = [];
const silent = [];
let held = 0;
async function look([url, quotes]) {
  let html;
  try {
    const answer = await fetch(url, { signal: AbortSignal.timeout(40_000), headers: { accept: 'text/html', 'user-agent': 'Mozilla/5.0 (compatible; link check)' } });
    if (!answer.ok) throw new Error(`answered ${answer.status}`);
    html = await answer.text();
  } catch (error) {
    silent.push(`${url}: ${error instanceof Error ? error.message : String(error)} (${quotes.length} quoted)`);
    return;
  }
  // The words as shown, then those in the data a script draws the page from, where some sites keep them
  const shown = bare(html);
  const data = bare(html.replace(/<\/?script\b[^>]*>/gi, ' ').replace(/\\u([0-9a-f]{4})/gi, (_, code) => String.fromCodePoint(Number.parseInt(code, 16))).replace(/\\[nrt"]/g, ' '));
  for (const { tool, question, quote } of quotes) {
    const words = bare(quote);
    if (shown.includes(words) || data.includes(words)) held += 1;
    else gone.push(`${tool}, ${question}: "${quote}"\n    ${url}`);
  }
}

const left = [...pages];
await Promise.all(Array.from({ length: 6 }, async () => {
  for (let next = left.shift(); next; next = left.shift()) await look(next);
}));

console.log(`Read on ${read_on}. ${held} quotes are still on their page.`);
if (silent.length > 0) console.log(`\nPages that did not answer, to be looked at in a browser:\n  ${silent.sort().join('\n  ')}`);
if (gone.length > 0) {
  console.log(`\nNo longer found:\n  ${gone.sort().join('\n  ')}`);
  process.exitCode = 1;
}
