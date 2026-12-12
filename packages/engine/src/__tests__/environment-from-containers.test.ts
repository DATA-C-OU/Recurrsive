/**
 * What a repository's container definitions set for what they run, and the
 * package its JSX compiles to: each read from the repository's own files,
 * with a default where it says nothing.
 */

import { describe, it, expect } from 'vitest';
import type { InventoryEntry } from '../inventory.js';
import { extractEnvironmentSetByContainers, extractJsxRuntimes } from '../extract/project.js';

const entry = (path: string, content: string, language: InventoryEntry['language'] = 'other', role: InventoryEntry['role'] = 'build'): InventoryEntry =>
  ({ path, content, language, role, bytes: content.length, lines: content.split('\n').length, hash: 'x' });
const sets = (files: InventoryEntry[]) => extractEnvironmentSetByContainers(files).map((e) => `${e.name} ${e.loc.file}:${e.loc.line}`);

describe('what a Dockerfile\'s image sets', () => {
  it('reads both forms of ENV, continued lines, and only the stages the shipped image is built from', () => {
    expect(sets([entry('Dockerfile', [
      'FROM node:22 AS deps',
      'ENV CI_ONLY=1',
      'FROM node:22 AS base',
      'ENV NODE_ENV=production \\',
      '    PORT="3000" HOSTNAME=0.0.0.0',
      'ENV LEGACY_FORM some value',
      '# ENV COMMENTED=1',
      'FROM base',
      'ARG VERSION',
      'ENV APP_VERSION=$VERSION BUILD_ID=${GIT_SHA} EMPTY=',
      'ENV TZ_NAME=UTC',
    ].join('\n'), 'dockerfile')])).toEqual(['TZ_NAME Dockerfile:11', 'NODE_ENV Dockerfile:4', 'PORT Dockerfile:4', 'HOSTNAME Dockerfile:4', 'LEGACY_FORM Dockerfile:6']);
  });

  it('says nothing of a Dockerfile among fixtures or tests', () => {
    expect(sets([entry('test/fixtures/Dockerfile', 'FROM node\nENV X=1', 'dockerfile', 'fixture'), entry('e2e/Dockerfile', 'FROM node\nENV Y=1', 'dockerfile', 'test')])).toEqual([]);
  });
});

describe('what a Compose file sets', () => {
  it('reads literal values in both shapes, and leaves what passes another variable on, or is left empty', () => {
    expect(sets([entry('docker-compose.yml', [
      'services:',
      '  app:',
      '    environment:',
      '      DATABASE_URL: postgres://db/app',
      '      SECRET: ${SECRET}',
      '      EMPTY:',
      '  worker:',
      '    environment:',
      '      - QUEUE=jobs',
      '      - "RETRIES=3"',
      '      - PASSED_THROUGH',
      '      - FROM_HOST=${FROM_HOST:-x}',
    ].join('\n'), 'yaml', 'config')])).toEqual(['DATABASE_URL docker-compose.yml:4', 'QUEUE docker-compose.yml:9', 'RETRIES docker-compose.yml:10']);
  });

  it('says nothing of a file it cannot read, or one with no services', () => {
    expect(sets([entry('compose.yaml', 'services: [unclosed', 'yaml', 'config'), entry('compose.prod.yml', 'version: "3"', 'yaml', 'config')])).toEqual([]);
  });
});

describe('the package JSX compiles to', () => {
  it('is what each tsconfig or jsconfig names, by its directory', () => {
    expect(extractJsxRuntimes([
      entry('tsconfig.json', '{ "compilerOptions": { "jsx": "react-jsx" } }', 'json', 'config'),
      entry('apps/widget/tsconfig.json', '{ /* comments are allowed */ "compilerOptions": { "jsxImportSource": "preact", } }', 'json', 'config'),
      entry('apps/site/jsconfig.json', '{ "compilerOptions": { "jsxImportSource": "solid-js" } }', 'json', 'config'),
    ])).toEqual([{ dir: 'apps/site', source: 'solid-js' }, { dir: 'apps/widget', source: 'preact' }]);
  });
});
