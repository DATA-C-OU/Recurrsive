/**
 * The website's CLI reference is generated from --help
 * (apps/website/scripts/cli-reference.mjs). This fails when a command is
 * added, removed or renamed without regenerating it, so the public docs
 * never list commands that do not exist.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { createProgram } from '../index.js';

const reference = JSON.parse(readFileSync(resolve(__dirname, '../../../website/src/app/docs/cli-reference/commands.json'), 'utf8')) as Array<{
  name: string; subcommands: Array<[string, string]>;
}>;

describe('website CLI reference', () => {
  it('lists exactly the commands and subcommands the CLI registers', () => {
    const program = createProgram();
    const actual = program.commands.map((c) => ({
      name: [c.name(), ...c.aliases()].join('|'),
      subs: c.commands.map((s) => s.name()).sort(),
    }));
    const documented = reference.map((r) => ({ name: r.name, subs: r.subcommands.map(([u]) => u.split(/[\s|]/)[0]!).sort() }));
    expect(documented).toEqual(actual);
  });
});
