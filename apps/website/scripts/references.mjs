#!/usr/bin/env node
/**
 * What each surface of the product offers, printed from the surface itself:
 * the commands of the CLI (its own help), the operations of the API (the
 * routes it registers), the tools of the MCP server (what it tells a client)
 * and the rules (the analyzers' catalog). The website documents nothing that
 * is not there, and a test beside each surface fails when the copy here is
 * not what the surface says.
 *
 *   pnpm build && node apps/website/scripts/references.mjs
 */

import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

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

const { ANALYZER_DEFINITIONS, languagesRead } = await built('packages/analyzers/dist/index.js');
const { knownName } = await built('packages/core/dist/index.js');
const rules = ANALYZER_DEFINITIONS.map((a) => ({
  id: a.id, name: a.name, description: a.description,
  rules: a.rules.map((r) => ({
    id: r.id, title: r.title, severity: r.severity, precision: r.precision, judged: r.judged !== undefined, basis: r.basis,
    knownAs: r.knownAs.map(knownName), why: r.rationale, fix: r.fix, languages: languagesRead(r) ?? null,
  })),
}));

mkdirSync(DATA, { recursive: true });
for (const [file, data] of Object.entries({ commands, api, mcp, rules })) writeFileSync(join(DATA, `${file}.json`), `${JSON.stringify(data, null, 1)}\n`);
console.log(`${commands.commands.length} commands, ${api.areas.reduce((n, a) => n + a.operations.length, 0)} operations in ${api.areas.length} areas, ${api.shapes.length} shapes, ${mcp.tools.length} tools, ${rules.reduce((n, a) => n + a.rules.length, 0)} rules → ${DATA}`);
process.exit(0);
