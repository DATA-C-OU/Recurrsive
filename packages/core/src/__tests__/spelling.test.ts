/**
 * One spelling across the product: US English, as its commands and API
 * already are (`recurrsive analyze`, `analyze_project`, `/api/v1/analyze`).
 * Every surface a person reads (the dashboard, the website and its docs, the
 * CLI, MCP, the server's messages, the reports, the README and the docs) is
 * written so. The records (ROADMAP, CHANGELOG, STRATEGY) keep what they said
 * when they said it.
 */

import { describe, it, expect } from 'vitest';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

const ROOT = join(__dirname, '..', '..', '..', '..');
const SCANNED = ['apps', 'packages', 'scripts', 'docs', 'README.md', 'CONTRIBUTING.md', 'action.yml'];
const RECORDS = new Set(['docs/ROADMAP.md', 'CHANGELOG.md', 'docs/STRATEGY.md']);
const SKIPPED_DIRS = new Set(['node_modules', 'dist', '.next', '.turbo', 'coverage', 'fixtures']);

// The British forms, each with its US one; written in parts so this file does not refuse itself
const BRITISH: ReadonlyArray<readonly [string, string]> = [
  ['analy' + 's(e|ed|ing)', 'analyze, analyzed, analyzing'],
  ['organi' + 's(e|ed|ing|ation|ations)', 'organize, organization'],
  ['behavio' + 'ur(s|al)?', 'behavior'],
  ['colo' + 'ur(s|ed)?', 'color'],
  ['favo' + 'ur(s|ed)?', 'favor'],
  ['cent' + 're', 'center'],
  ['licen' + 'ce', 'license'],
  ['(recogni|prioriti|summari|normali|seriali|optimi)' + 's(e|es|ed|ation|able)', '-ize, -ization'],
  ['judge' + 'ments?', 'judgment'],
  ['(cance|labe|mode)' + 'll(ed|ing)', 'canceled, labeled, modeling'],
  ['catalo' + 'gues?', 'catalog'],
  ['defen' + 'ce', 'defense'],
  ['artef' + 'acts?', 'artifact'],
  ['(miss)?spel' + 't', 'spelled, misspelled'],
  ['lear' + 'nt', 'learned'],
];
const PATTERN = new RegExp(`\\b(${BRITISH.map(([p]) => p).join('|')})\\b`, 'i');

function files(path: string): string[] {
  const full = join(ROOT, path);
  if (!statSync(full).isDirectory()) return [path];
  return readdirSync(full).flatMap((name) => (SKIPPED_DIRS.has(name) ? [] : files(join(path, name))));
}

describe('the spelling of the product', () => {
  it('is US English on every surface a person reads', () => {
    const hits = SCANNED.flatMap(files)
      .filter((f) => /\.(ts|tsx|mjs|js|md|yml|yaml|css)$/.test(f) && !RECORDS.has(f))
      .flatMap((f) => readFileSync(join(ROOT, f), 'utf8').split('\n').flatMap((line, i) => {
        const m = PATTERN.exec(line);
        return m ? [`${relative(ROOT, join(ROOT, f))}:${i + 1}: ${m[0]}`] : [];
      }));
    expect(hits).toEqual([]);
  });
});
