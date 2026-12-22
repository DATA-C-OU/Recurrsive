/**
 * The website's CLI reference is generated from the CLI's own help
 * (apps/website/scripts/cli-reference.mjs, via src/reference.ts). This fails
 * when anything it publishes differs from the CLI: a command, a description,
 * an option, a default or a global option. Regenerate it after a change.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { createProgram } from '../index.js';
import { buildReference } from '../reference.js';

const published = JSON.parse(readFileSync(resolve(__dirname, '../../../website/src/app/docs/cli-reference/commands.json'), 'utf8')) as unknown;

describe('website CLI reference', () => {
  it('is exactly what the CLI prints in its help', () => {
    expect(published).toEqual(buildReference(createProgram()));
  });

  it('says of every command where it works, by the CLI\'s own word', () => {
    const scopes = new Map(buildReference(createProgram()).commands.map((c) => [c.name.split('|')[0]!, c.scope]));
    // What reads the project's directory is local, the working tree's change included; what needs a sign-in is the server's
    for (const name of ['init', 'analyze', 'opportunities', 'graph', 'report', 'gate', 'change']) expect(scopes.get(name), name).toBe('local');
    for (const name of ['projects', 'batch', 'audit', 'webhooks', 'login', 'logout', 'whoami']) expect(scopes.get(name), name).toBe('server');
    expect([...scopes.values()].every((s) => s === 'local' || s === 'server')).toBe(true);
  });
});
