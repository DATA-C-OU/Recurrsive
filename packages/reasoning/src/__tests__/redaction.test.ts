/**
 * No credential in the repository reaches the model provider: the location of
 * a hardcoded key is the key's own line, so every line read from the checkout
 * for the model (excerpts, and the lines a debate's lookups answer with) is
 * redacted as it is read, with the patterns the engine's secret scanner uses.
 * The scanner, on the same repository, still finds both.
 */

import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { extractFacts } from '@recurrsive/engine';
import { REDACTED_KEY_MATERIAL } from '@recurrsive/core';
import { Checkout, sourceExcerpt } from '@recurrsive/engine';
import { codeContext, ShownLines, type CodeContext, lookupFilesOf } from '../context.js';

// An access key ID as AWS issues one (its documented example, ending in EXAMPLE, is no credential) and a private key,
// both assembled here so that no key-shaped text sits in the source
const AWS = ['AKIA', 'Q3EGUD7PSZT5XK4M'].join('');
const BEGIN = ['-----BEGIN', 'RSA PRIVATE KEY-----'].join(' ');
const END = ['-----END', 'RSA PRIVATE KEY-----'].join(' ');
const MATERIAL = ['MIIEowIBAAKCAQEAu1SU1LfVLPHCozMxH2Mo4lgOEePzNm0tRgeLezV6ffAt0gun', 'VTLw7onLRnrq0IzW7yWR7QkrmBL7jTKEn5uqKhbwKfBstIsbMY2Zkp18gnTxKab'];

const FILES: Record<string, string> = {
  'src/storage.ts': [
    "import { S3 } from './s3';",
    '',
    `export const ACCESS_KEY_ID = '${AWS}';`,
    'export const client = new S3({ accessKeyId: ACCESS_KEY_ID });',
  ].join('\n'),
  'src/s3.ts': 'export class S3 { constructor(readonly options: { accessKeyId: string }) {} }\n',
  'src/deploy.ts': [
    `export const DEPLOY_KEY = \`${BEGIN}`,
    MATERIAL[0]!,
    MATERIAL[1]!,
    `${END}\`;`,
    '',
  ].join('\n'),
  'src/uses.ts': "import { DEPLOY_KEY } from './deploy';\nexport const key = DEPLOY_KEY;\n",
};

let repo = '';
let context: CodeContext;

beforeAll(async () => {
  repo = await mkdtemp(join(tmpdir(), 'redaction-'));
  for (const [path, text] of Object.entries(FILES)) {
    await mkdir(join(repo, path, '..'), { recursive: true });
    await writeFile(join(repo, path), text);
  }
  const facts = await extractFacts(repo);
  const checkout = new Checkout(repo);
  await checkout.load(lookupFilesOf(facts));
  context = codeContext(checkout, facts);
});

afterAll(() => rm(repo, { recursive: true, force: true }));

/** Nothing of either secret, whatever was read. */
function expectNoSecret(text: string): void {
  expect(text).not.toContain(AWS);
  expect(text).not.toContain('IOSFODNN7');
  for (const m of MATERIAL) expect(text).not.toContain(m.slice(0, 16));
}

/** The code at a line, as the reasoning step reads it from the checkout. */
async function excerptAt(file: string, line: number): Promise<string | null> {
  const checkout = new Checkout(repo);
  await checkout.load([file]);
  return sourceExcerpt(checkout, file, line);
}

describe('what is read from the checkout for the model', () => {
  it('shows a key\'s first characters and its length at its location, never the key', async () => {
    const excerpt = (await excerptAt('src/storage.ts', 3))!;
    expect(excerpt).toContain("    3 | export const ACCESS_KEY_ID = 'AKIA… (20 chars)';");
    expectNoSecret(excerpt);
  });

  it('keeps a private key\'s header and drops its material, line by line, keeping the numbering', async () => {
    const excerpt = (await excerptAt('src/deploy.ts', 1))!;
    expect(excerpt.split('\n')).toEqual([
      `    1 | export const DEPLOY_KEY = \`${BEGIN}`,
      `    2 | ${REDACTED_KEY_MATERIAL}`,
      `    3 | ${REDACTED_KEY_MATERIAL}`,
      `    4 | ${END}\`;`,
    ]);
    expectNoSecret(excerpt);
  });

  it('answers a debate\'s lookups with redacted lines too: a definition, and every place a text appears', () => {
    const shown = new ShownLines();
    const definition = context.answer({ kind: 'definition', term: 'DEPLOY_KEY' }, { file: 'src/uses.ts', line: 2 }, shown);
    const mentions = context.answer({ kind: 'mentions', term: 'ACCESS_KEY_ID' }, { file: 'src/storage.ts', line: 4 }, shown);
    const lines = [...definition, ...mentions].flatMap((e) => e.excerpt.lines.map((l) => l.text));
    expect(lines).toContain(REDACTED_KEY_MATERIAL);
    expect(lines).toContain("export const ACCESS_KEY_ID = 'AKIA… (20 chars)';");
    expectNoSecret(lines.join('\n'));
    // a debater cannot search the key out either
    expect(context.answer({ kind: 'mentions', term: AWS }, { file: 'src/storage.ts', line: 4 }, new ShownLines())[0]!.label).toMatch(/^No line contains/);
  });

  it('the construct the first reading is shown is redacted', () => {
    const construct = context.construct('src/storage.ts', 3)!;
    expectNoSecret(construct.excerpt.lines.map((l) => l.text).join('\n'));
  });
});

describe('the engine\'s secret scanner, with the same patterns', () => {
  it('still finds both secrets, with a preview only', async () => {
    const facts = await extractFacts(repo);
    expect(facts.secrets.map((s) => [s.kind, s.loc.file, s.loc.line, s.preview]).sort()).toEqual([
      ['aws_access_key', 'src/storage.ts', 3, 'AKIA… (20 chars)'],
      ['private_key', 'src/deploy.ts', 1, '----… (31 chars)'],
    ]);
  });
});
