/** What a change does, as Markdown: what it introduces is said in full where it is read, the rest a line each. */
import { describe, expect, it } from 'vitest';
import { knownName } from '@recurrsive/core';
import type { ChangeReport, FindingChange } from '@recurrsive/engine';
import { changeMarkdown } from '../change.js';

const one = (over: Partial<FindingChange> = {}): FindingChange => ({
  id: 'f1', rule: 'security.sql-built-from-input', title: 'SQL built from request input', severity: 'high', category: 'security', before: 0, after: 1,
  locations: [{ file: 'src/cats.ts', line: 2 }], ...over,
});
const detail: NonNullable<FindingChange['detail']> = {
  finding_id: 'f1', statement: '1 query in src/cats.ts is written with request data.', severity: 'high', evidence: [], on_written_lines: true, code_note: null,
  fix: 'Pass values as bound parameters.', known_as: [knownName('SQL injection'), knownName('CWE-89')],
  locations: [{ file: 'src/cats.ts', start_line: 2, url: 'https://github.com/acme/cats/blob/abc/src/cats.ts#L2', code: { lines: [{ n: 1, text: 'const a = 1;' }, { n: 2, text: 'db.query(`${x}`);' }] } }],
};
const report = (over: Partial<ChangeReport> = {}): ChangeReport => ({
  base: { ref: 'main', commit: 'a'.repeat(40) }, head: { commit: 'b'.repeat(40), uncommitted: [] }, introduced: [], fixed: [], suppressed: [], noLongerAssessed: [], newlyAssessed: [], leadsNowhere: [],
  notJudged: { rules: [], reason: '' }, verdict: 'pass', reasons: [], rules: 'The rules.', summary: 'This change introduces no finding. It passes.', ...over,
});

describe('what a change does, in Markdown', () => {
  it('says what it introduces in full, with the way to its lines, and the others a line each', () => {
    const text = changeMarkdown(report({ introduced: [one({ gate: 'fail', detail }), one({ id: 'f2', gate: 'warn', severity: 'medium' })], fixed: [one({ before: 2, after: 0 })], verdict: 'fail' }));
    expect(text).toContain([
      '### Introduced (2)', '',
      '#### SQL built from request input', '',
      '**fails the gate** · high · `security.sql-built-from-input` · also called SQL injection, CWE-89', '',
      '1 query in src/cats.ts is written with request data.', '',
      '[`src/cats.ts:2`](https://github.com/acme/cats/blob/abc/src/cats.ts#L2)', '', '```',
    ].join('\n'));
    expect(text).toContain('```\n\n**How to fix it.** Pass values as bound parameters.\n\n- warns · medium · SQL built from request input');
    expect(text).toContain('### Fixed (1)\n\n- high · SQL built from request input');
    expect(text).not.toMatch(/\n{3}/);
  });

  it('says once what no analysis sees of what it fixes', () => {
    const fixed = [one({ before: 1, after: 0, check_yourself: 'Replace the credential.' }), one({ id: 'f2', before: 1, after: 0, check_yourself: 'Replace the credential.' })];
    const text = changeMarkdown(report({ fixed }));
    expect(text.split('Replace the credential.')).toHaveLength(2);
    expect(text).toMatch(/### Fixed \(2\)\n\n- [^\n]+\n- [^\n]+\n\n\*\*Check yourself\.\*\* Replace the credential\.\n/);
  });

  it('says how a place is reached before the place, each step with its line and the way to it', () => {
    const way = [{ says: 'GET /cats', file: 'src/app.ts', start_line: 5, text: "app.get('/cats', async (req, res) => {", url: 'https://github.com/acme/cats/blob/abc/src/app.ts#L5' }, { says: 'find()', file: 'src/app.ts', start_line: 6 }];
    expect(changeMarkdown(report({ introduced: [one({ detail: { ...detail, locations: detail.locations.map((l) => ({ ...l, way })) } })] }))).toContain([
      'How it is reached:', '',
      "1. `GET /cats` at [`src/app.ts:5`](https://github.com/acme/cats/blob/abc/src/app.ts#L5): `app.get('/cats', async (req, res) => {`",
      '2. `find()` at `src/app.ts:6`', '',
      '[`src/cats.ts:2`](https://github.com/acme/cats/blob/abc/src/cats.ts#L2)',
    ].join('\n'));
  });

  it('a finding that grew says which of its places are shown', () => {
    expect(changeMarkdown(report({ introduced: [one({ before: 1, after: 2, detail })] }))).toContain('#### SQL built from request input (1 → 2; the places this change wrote or leads to are below)');
    expect(changeMarkdown(report({ introduced: [one({ before: 1, after: 2, detail: { ...detail, on_written_lines: false, code_note: 'No code is kept.' } })] }))).toContain('(1 → 2)\n');
  });

  it('says of a finding with other places how many of them the change moved', () => {
    const text = changeMarkdown(report({ introduced: [one({ severity: 'critical', before: 0, after: 1, among: 3, detail }), one({ id: 'f2', before: 1, after: 2, among: 4 })] }));
    expect(text).toContain('#### SQL built from request input (0 → 1 of its 3 places; the places this change wrote or leads to are below)');
    expect(text).toContain('- high · SQL built from request input (1 → 2 of its 4 places) · `security.sql-built-from-input`');
  });

  it('one that introduces nothing is its summary and what it was judged by', () => {
    expect(changeMarkdown(report())).toBe(`## What this change does\n\n✅ This change introduces no finding. It passes.\n\nJudged against main (aaaaaaaaaa), at bbbbbbbbbb. The rules.\n`);
  });
});
