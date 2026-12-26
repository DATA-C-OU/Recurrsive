#!/usr/bin/env node
/**
 * What each surface of the product offers, printed from the surface itself:
 * the commands of the CLI (its own help), the operations of the API (the
 * routes it registers), the tools of the MCP server (what it tells a client)
 * and the rules (the analyzers' catalog, and an example of each, colored as
 * the dashboard colors code). The website documents nothing that
 * is not there, and a test beside each surface fails when the copy here is
 * not what the surface says.
 *
 *   pnpm build && node apps/website/scripts/references.mjs
 */

import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { codeLanguageOf } from '../../dashboard/src/lib/code-language.ts';
import { highlightLines } from '../../dashboard/src/lib/highlight.ts';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '../../..');
const DATA = join(ROOT, 'apps/website/src/data');
const built = (path) => import(pathToFileURL(join(ROOT, path)).href);

const cli = await built('apps/cli/dist/reference.js');
const { createProgram } = await built('apps/cli/dist/index.js');
const commands = cli.buildReference(createProgram());

// The routes are known once a server has registered them: one on a store in memory, that listens nowhere
Object.assign(process.env, { NODE_ENV: 'test', JWT_SECRET: 'x'.repeat(48), LOG_LEVEL: 'error' });
delete process.env.DATABASE_URL;
const { createServer } = await built('apps/server/dist/index.js');
const server = await createServer({ logger: false, rateLimitMax: 0 });
await server.ready();
const { buildDeliveries, buildReference, buildShapes } = await built('apps/server/dist/reference.js');
const api = { areas: buildReference(), shapes: buildShapes(), deliveries: buildDeliveries() };
await server.close();

const mcp = await (await built('apps/mcp/scripts/reference.mjs')).buildReference();

const { ANALYZER_DEFINITIONS, examplesOf, languagesRead } = await built('packages/analyzers/dist/index.js');
const { changedLines, knownName, rulePage } = await built('packages/core/dist/index.js');
const rules = ANALYZER_DEFINITIONS.map((a) => ({
  id: a.id, name: a.name, description: a.description,
  rules: a.rules.map((r) => ({
    id: r.id, page: new URL(rulePage(r.id)).pathname, title: r.title, severity: r.severity, precision: r.precision, judged: r.judged !== undefined, basis: r.basis,
    knownAs: r.knownAs.map(knownName), why: r.rationale, fix: r.fix, checkYourself: r.checkYourself ?? null, languages: languagesRead(r) ?? null,
  })),
}));

/** A file of an example: each line, what becomes of it and its colored pieces, each side read as the file it is. */
function drawn({ file, change }) {
  const lines = changedLines(change);
  const language = codeLanguageOf(file);
  const pieces = new Map();
  for (const other of ['removed', 'added']) {
    const side = lines.flatMap((l, i) => (l.is === other ? [] : [i]));
    const colored = language ? highlightLines(side.map((i) => lines[i].text), language) : [];
    side.forEach((i, at) => pieces.set(i, colored[at] ?? [{ text: lines[i].text }]));
  }
  return { file, lines: lines.map((l, i) => ({ is: l.is, pieces: pieces.get(i) })) };
}
const examples = Object.fromEntries(ANALYZER_DEFINITIONS.flatMap((a) => a.rules).map((r) => [r.id, examplesOf(r.id).map((e) => ({ ...e, files: e.files.map(drawn) }))]));

mkdirSync(DATA, { recursive: true });
// A line an example: a change of one is read as such, and the pieces of its code are not one line each
writeFileSync(join(DATA, 'examples.json'), `{\n${Object.entries(examples).map(([id, of]) => `${JSON.stringify(id)}: [\n${of.map((e) => JSON.stringify(e)).join(',\n')}\n]`).join(',\n')}\n}\n`);
for (const [file, data] of Object.entries({ commands, api, mcp, rules })) writeFileSync(join(DATA, `${file}.json`), `${JSON.stringify(data, null, 1)}\n`);
console.log(`${commands.commands.length} commands, ${api.areas.reduce((n, a) => n + a.operations.length, 0)} operations in ${api.areas.length} areas, ${api.shapes.length} shapes, ${mcp.tools.length} tools, ${rules.reduce((n, a) => n + a.rules.length, 0)} rules → ${DATA}`);
process.exit(0);
