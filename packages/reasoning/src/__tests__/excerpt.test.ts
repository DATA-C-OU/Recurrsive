import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { mkdtemp, mkdir, writeFile, symlink, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { MAX_EXCERPT_LINES, readSourceExcerpt } from '../excerpt.js';

let base = '';
let repo = '';

beforeAll(async () => {
  base = await mkdtemp(join(tmpdir(), 'excerpt-'));
  repo = join(base, 'repo');
  await mkdir(join(repo, 'src'), { recursive: true });
  await mkdir(join(base, 'outside'));
  await writeFile(join(base, 'outside', 'secret.ts'), 'OUTSIDE-THE-CHECKOUT\n');
  await writeFile(join(repo, 'src', 'a.ts'), Array.from({ length: 20 }, (_, i) => `line ${i + 1}`).join('\n'));
  await writeFile(join(repo, 'src', 'long.ts'), `${Array.from({ length: 1812 }, (_, i) => `row ${i + 1}`).join('\n')}\n`);
  await symlink('../../outside/secret.ts', join(repo, 'src', 'linked.ts'));
  await symlink('../outside', join(repo, 'linked-dir'));
});

afterAll(() => rm(base, { recursive: true, force: true }));

describe('readSourceExcerpt', () => {
  it('returns the numbered line a location points at, with three lines either side', () => {
    expect(readSourceExcerpt(repo, 'src/a.ts', 10)!.split('\n')).toEqual(['    7 | line 7', '    8 | line 8', '    9 | line 9', '   10 | line 10', '   11 | line 11', '   12 | line 12', '   13 | line 13']);
    expect(readSourceExcerpt(repo, 'src/a.ts', 1)!.split('\n')).toEqual(['    1 | line 1', '    2 | line 2', '    3 | line 3', '    4 | line 4']);
    expect(readSourceExcerpt(repo, 'src/a.ts', 20)!.split('\n').at(-1)).toBe('   20 | line 20');
  });

  it('covers the whole construct when the location has a range: its end is never cut off', () => {
    const lines = readSourceExcerpt(repo, 'src/a.ts', 5, 12)!.split('\n');
    expect(lines[0]).toBe('    2 | line 2');
    expect(lines.at(-1)).toBe('   15 | line 15');
    expect(lines).toHaveLength(14);
    // An end before the start, or past the file, is not a range to trust
    expect(readSourceExcerpt(repo, 'src/a.ts', 10, 3)).toBe(readSourceExcerpt(repo, 'src/a.ts', 10));
    expect(readSourceExcerpt(repo, 'src/a.ts', 18, 500)!.split('\n').at(-1)).toBe('   20 | line 20');
  });

  it('shows the beginning and the end of a construct too long to show, and says which lines are left out', () => {
    const whole = readSourceExcerpt(repo, 'src/long.ts', 1, 1812)!.split('\n');
    expect(whole).toHaveLength(MAX_EXCERPT_LINES);
    expect(whole[0]).toBe('    1 | row 1');
    expect(whole[46]).toBe('   47 | row 47');
    expect(whole[47]).toBe('      | … lines 48–1800 not shown …');
    expect(whole[48]).toBe(' 1801 | row 1801');
    expect(whole.at(-1)).toBe(' 1812 | row 1812'); // the file's last line: its length can be read off the excerpt
    // Exactly as many lines as fit are shown whole
    const fits = readSourceExcerpt(repo, 'src/long.ts', 104, 157)!.split('\n');
    expect(fits).toHaveLength(MAX_EXCERPT_LINES);
    expect(fits.some((l) => l.includes('not shown'))).toBe(false);
    expect(readSourceExcerpt(repo, 'src/long.ts', 104, 158)!).toContain('not shown');
  });

  it('reads nothing outside the checkout: no parent paths, no symbolic links to a file or through a directory', () => {
    expect(readSourceExcerpt(repo, '../outside/secret.ts', 1)).toBeNull();
    expect(readSourceExcerpt(repo, '/etc/passwd', 1)).toBeNull();
    expect(readSourceExcerpt(repo, 'src/linked.ts', 1)).toBeNull();
    expect(readSourceExcerpt(repo, 'linked-dir/secret.ts', 1)).toBeNull();
  });

  it('is null for a missing file, a directory or a line out of range', () => {
    expect(readSourceExcerpt(repo, 'src/missing.ts', 1)).toBeNull();
    expect(readSourceExcerpt(repo, 'src', 1)).toBeNull();
    expect(readSourceExcerpt(repo, 'src/a.ts', 99)).toBeNull();
    expect(readSourceExcerpt(repo, 'src/a.ts', 0)).toBeNull();
  });
});
