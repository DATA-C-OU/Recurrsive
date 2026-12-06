#!/usr/bin/env node
// Regenerates src/app/docs/cli-reference/commands.json from the built CLI's
// own help (apps/cli/src/reference.ts), so the website never documents a
// command, option or default that is not the CLI's. A CLI test fails when
// the published copy differs.
//   pnpm --filter @recurrsive/cli build && node apps/website/scripts/cli-reference.mjs
import { writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const dist = join(here, '../../cli/dist');
const OUT = join(here, '../src/app/docs/cli-reference/commands.json');

const { createProgram } = await import(pathToFileURL(join(dist, 'index.js')).href);
const { buildReference } = await import(pathToFileURL(join(dist, 'reference.js')).href);
const reference = buildReference(createProgram());

writeFileSync(OUT, `${JSON.stringify(reference, null, 1)}\n`);
console.log(`${reference.commands.length} commands, ${reference.commands.reduce((n, c) => n + c.subcommands.length, 0)} subcommands, ${reference.globalOptions.length} global options → ${OUT}`);
