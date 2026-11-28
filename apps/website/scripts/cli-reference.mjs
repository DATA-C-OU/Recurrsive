#!/usr/bin/env node
// Regenerates src/app/docs/cli-reference/commands.json from the built CLI's
// own --help output, so the website never documents commands that do not exist.
//   pnpm --filter @recurrsive/cli build && node apps/website/scripts/cli-reference.mjs
import { execFileSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const BIN = join(here, '../../cli/dist/bin.js');
const OUT = join(here, '../src/app/docs/cli-reference/commands.json');

const help = (args) => execFileSync('node', [BIN, ...args, '--help'], { encoding: 'utf8', env: { ...process.env, NO_COLOR: '1' } });

function section(text, title) {
  const lines = text.split('\n');
  const start = lines.findIndex((l) => l.startsWith(`${title}:`));
  if (start < 0) return [];
  const rows = [];
  for (const line of lines.slice(start + 1)) {
    if (/^\S/.test(line)) break;
    const m = line.match(/^ {2}(\S.*?)\s{2,}(\S.*)$/);
    if (m) rows.push([m[1].trim(), m[2].trim()]);
    else if (rows.length && /^\s{4,}\S/.test(line)) rows[rows.length - 1][1] += ` ${line.trim()}`;
  }
  return rows;
}

const commands = section(help([]), 'Commands')
  .filter(([usage]) => !usage.startsWith('help'))
  .map(([usage, description]) => {
    const name = usage.split(/\s/)[0];
    const primary = name.split('|')[0];
    const text = help([primary]);
    return {
      name,
      usage: usage.replace(name, primary),
      description,
      options: section(text, 'Options').filter(([flag]) => !flag.startsWith('-h, --help')),
      subcommands: section(text, 'Commands').filter(([usage]) => !usage.startsWith('help')).map(([u, d]) => [u.replace(' [options]', ''), d]),
    };
  });

writeFileSync(OUT, `${JSON.stringify(commands, null, 1)}\n`);
console.log(`${commands.length} commands, ${commands.reduce((n, c) => n + c.subcommands.length, 0)} subcommands → ${OUT}`);
