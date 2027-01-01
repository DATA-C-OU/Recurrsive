/** What a change introduces, beside its lines, in the form each pipeline takes it; and nothing of the code under review commands one. */
import { describe, expect, it } from 'vitest';
import type { ChangeReport, FindingChange } from '#engine';
import { asCodeQuality, asLoggingCommand, asWorkflowCommand, commandsNothing, remarksOf } from '../annotations.js';

const place = (file: string, start_line: number, end_line = start_line) => ({ file, start_line, end_line });
const one = (id: string, over: Partial<FindingChange>, places: ReturnType<typeof place>[] = [], fix: string | null = null): FindingChange => ({
  id, rule: 'security.sql-built-from-input', title: 'SQL built from request input', severity: 'high', category: 'security', before: 0, after: places.length,
  locations: places.map((p) => ({ file: p.file, line: p.start_line })),
  ...(places.length > 0 ? { detail: { finding_id: id, statement: `It is in ${id}.`, severity: 'high' as const, evidence: [], on_written_lines: true, code_note: null, fix, known_as: [], locations: places } } : {}),
  ...over,
});
const change = (introduced: FindingChange[], leadsNowhere: ChangeReport['leadsNowhere'] = []) => ({ introduced, leadsNowhere });

describe('the remarks of a change', () => {
  it('give every finding one before any has two, what fails the gate first, from the root of the repository', () => {
    const remarks = remarksOf(change([
      one('a', { gate: 'warn' }, [place('a.ts', 1), place('a.ts', 9, 12)]), one('b', { gate: 'fail' }, [place('b.ts', 2), place('b2.ts', 3)]), one('c', {}, [place('c.ts', 4)]), one('d', { gate: 'fail', locations: [{ file: 'd.ts' }] }),
    ], [{ file: 'e.ts', specifier: './gone' }]), 'apps/web/');
    expect(remarks.map((r) => `${r.level} ${r.file}:${r.line ?? '-'}`)).toEqual([
      'fail apps/web/b.ts:2', 'fail apps/web/d.ts:-', 'fail apps/web/b2.ts:3', 'warn apps/web/a.ts:1', 'warn apps/web/e.ts:-', 'warn apps/web/a.ts:9', 'note apps/web/c.ts:4',
    ]);
    expect(remarks.find((r) => r.line === 9)).toMatchObject({ endLine: 12 });
    expect(new Set(remarks.map((r) => r.id)).size).toBe(remarks.length);
  });

  it('are known again when their lines moved', () => {
    const ids = (line: number) => remarksOf(change([one('a', {}, [place('a.ts', line), place('a.ts', line + 5)])])).map((r) => r.id);
    expect(ids(1)).toEqual(ids(100));
  });
});

describe('a remark', () => {
  const [remark] = remarksOf(change([one('a', { gate: 'fail', title: 'A, b: c' }, [place('src/a,b.ts', 2, 4)], 'Use 100% of it.\nThen [that]; this.')]));

  it('is a command of GitHub Actions, on one line, with what would end a part of it written out', () => {
    expect(asWorkflowCommand(remark!)).toBe('::error file=src/a%2Cb.ts,line=2,endLine=4,title=A%2C b%3A c (security.sql-built-from-input)::It is in a.%0A%0AHow to fix it: Use 100%25 of it.%0AThen [that]; this.');
    expect(asWorkflowCommand({ ...remark!, level: 'warn' })).toMatch(/^::warning /);
    expect(asWorkflowCommand({ ...remark!, level: 'note' })).toMatch(/^::notice /);
  });

  it('is read whole on GitHub, which cuts a line that is wider than its card', () => {
    const says = `${'word '.repeat(60).trim()}\n\n${'x'.repeat(200)} end`;
    const lines = asWorkflowCommand({ ...remark!, says }).split('::').at(-1)!.split('%0A');
    expect(lines.filter((line) => line.length > 96)).toEqual(['x'.repeat(200)]);
    expect(lines.join(' ').replace(/ +/g, ' ')).toBe(says.replace(/\s+/g, ' '));
  });

  it('is a command of Azure Pipelines, the same way', () => {
    expect(asLoggingCommand({ ...remark!, file: 'src/a;b].ts', says: 'x]\ny%' })).toBe('##vso[task.logissue type=error;sourcepath=src/a%3Bb%5D.ts;linenumber=2;code=security.sql-built-from-input]A, b: c: x%5D%0Ay%AZP25');
    expect(asLoggingCommand({ ...remark!, level: 'note' })).toContain('type=warning;');
  });

  it('is an entry of GitLab\'s report with the six it asks for, a line for one that has none', () => {
    const report = JSON.parse(asCodeQuality([remark!, { ...remark!, line: undefined, severity: 'critical' }])) as unknown[];
    expect(report).toEqual([
      { description: 'A, b: c: It is in a.', check_name: 'security.sql-built-from-input', fingerprint: remark!.id, severity: 'critical', location: { path: 'src/a,b.ts', lines: { begin: 2 } } },
      expect.objectContaining({ severity: 'blocker', location: { path: 'src/a,b.ts', lines: { begin: 1 } } }),
    ]);
  });
});

describe('a text a pipeline prints', () => {
  it('commands nothing, whatever it holds', () => {
    const text = '::add-mask::x\n   ::Error file=a::b\n  12 ## heading ##vso[task.setvariable variable=a]b ##[command]x\nstd::vector a::b';
    const printed = commandsNothing(text);
    expect(printed).not.toMatch(/^\s*::[a-z]/im);
    expect(printed).not.toMatch(/##(?:vso)?\[/);
    // and reads as it did
    expect(printed.replace(/ /g, '')).toBe(text.replace(/ /g, ''));
    expect(printed).toContain('std::vector a::b');
  });
});
