/**
 * The product's name is written once, in product.ts, and everything the
 * product goes by follows from it. Two halves of one rule: code reads the
 * name and never writes it, wherever it would stand (a page, a message, a
 * pattern, a comment, a test, an import: a package is `#core` in code, and a
 * manifest says once which package that is), and what cannot read it is
 * reached whole by the one command that renames (scripts/rename.mjs).
 *
 * Asked for by the owner: "never hardcode the product's name, it might
 * change". Before, it stood some 2,800 times in code, and a rename would
 * have been a hunt.
 */

import { describe, expect, it } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { PRODUCT, productOf } from '../product.js';
// @ts-expect-error a script, without types
import { isRecord, renaming } from '../../../../scripts/lib/rename.mjs';

const ROOT = resolve(__dirname, '../../../..');
const NOT_WRITTEN = new Set(['node_modules', 'dist', '.next', '.git', '.turbo', 'coverage', '.vercel', 'next-env.d.ts', PRODUCT.folder, 'data', '.env']);

/** Every file somebody wrote, by its path from the root. */
function written(dir = ''): string[] {
  return readdirSync(join(ROOT, dir), { withFileTypes: true }).flatMap((entry) => {
    if (NOT_WRITTEN.has(entry.name) && !(entry.name === 'data' && dir !== '')) return [];
    const at = dir ? `${dir}/${entry.name}` : entry.name;
    return entry.isDirectory() ? written(at) : entry.isFile() ? [at] : [];
  });
}

const FILES = written();
const read = (file: string): string => readFileSync(join(ROOT, file), 'utf8');
const isCode = (file: string): boolean => /\.(?:[cm]?[jt]sx?|css)$/.test(file) && file !== 'packages/core/src/product.ts';
/** As it is written, not in any case: a name can be a word of the language too. */
const name = new RegExp(`${PRODUCT.id}|${PRODUCT.name}|${PRODUCT.id.toUpperCase()}|\\b${PRODUCT.company}\\b`);

/** Where code may hold it: a comment that accepts a finding, which this product reads in its own code. */
const ACCEPTED = new RegExp(`${PRODUCT.ignoreMarker}(?= [a-z*]+[.*])`, 'g');

describe('the name of the product', () => {
  it('is written nowhere in code but where it is defined', () => {
    const code = FILES.filter(isCode);
    expect(code.length).toBeGreaterThan(900);
    const found = code.flatMap((file) => read(file).replace(ACCEPTED, '').split('\n')
      .flatMap((line, i) => (name.test(line) ? [`${file}:${i + 1}: ${line.trim().slice(0, 120)}`] : [])));
    expect(found, 'read it from PRODUCT (packages/core/src/product.ts); in a comment, say "the product"; import a package by the name its manifest\'s `imports` gives it (#core)').toEqual([]);
  });

  it('has no article before it in code: which one is right depends on the name', () => {
    const found = FILES.filter(isCode).flatMap((file) => [...read(file).matchAll(/\b[Aa]n? \$?\{PRODUCT\.(?:name|id|company)\}/g)].map((m) => `${file}: ${m[0]}`));
    expect(found, 'say "the", "your" or "its"').toEqual([]);
  });

  it('leaves everything else with one command: documents, manifests and workflows', () => {
    const next = productOf({ name: 'Every Other', company: 'Some Works', domain: 'other.example', repository: 'some-works/other' });
    const renamed = renaming(PRODUCT, next) as (text: string) => string;
    const left = FILES.filter((file) => !isRecord(file)).flatMap((file) => {
      const text = read(file);
      if (text.includes('\0')) return [];
      return [renamed(file), ...renamed(text).split('\n')].flatMap((line, i) => (name.test(line) ? [`${file}:${i}: ${line.trim().slice(0, 120)}`] : []));
    });
    expect(left).toEqual([]);
  });
});

describe('what a product goes by', () => {
  it('follows from what is said of it', () => {
    const next = productOf({ name: 'Every Other', company: 'Some Works', domain: 'other.example', repository: 'Some-Works/Other' });
    expect(next).toMatchObject({
      id: 'everyother', command: 'everyother', mcpCommand: 'everyother-mcp', folder: '.everyother', ignoreFile: '.everyotherignore', ignoreMarker: 'everyother-ignore',
      scope: '@everyother', settings: 'EVERYOTHER_', header: 'X-EveryOther-', scheme: 'everyother://', vendor: 'example.other',
      site: 'https://other.example', server: 'https://app.other.example', source: 'https://github.com/Some-Works/Other', checkout: 'Other', images: 'ghcr.io/some-works/everyother',
    });
    expect(next.setting('API_KEY')).toBe('EVERYOTHER_API_KEY');
    expect(productOf({ name: 'Every Other', company: 'Some Works', domain: 'other.example', repository: 'a/b', id: 'other' })).toMatchObject({ command: 'other', settings: 'OTHER_', header: 'X-EveryOther-' });
  });

  it('is renamed form by form, with the article the new name takes, and an address that stays is not half renamed', () => {
    const stays = productOf({ name: 'Every Other', company: PRODUCT.company, domain: PRODUCT.domain, repository: PRODUCT.repository });
    const renamed = renaming(PRODUCT, stays) as (text: string) => string;
    expect(renamed(`${'A'} ${PRODUCT.name} server at https://app.${PRODUCT.domain}: run \`${PRODUCT.command} login\`, set ${PRODUCT.setting('API_KEY')}, see ${PRODUCT.source}.`))
      .toBe(`An Every Other server at https://app.${PRODUCT.domain}: run \`everyother login\`, set EVERYOTHER_API_KEY, see ${PRODUCT.source}.`);
    expect(renamed(`cd ${PRODUCT.checkout} && cat ${PRODUCT.folder}/config.json ${PRODUCT.ignoreFile}`)).toBe(`cd ${PRODUCT.checkout} && cat .everyother/config.json .everyotherignore`);
  });
});
