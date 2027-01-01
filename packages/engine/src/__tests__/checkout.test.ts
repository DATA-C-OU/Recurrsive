import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { mkdtemp, mkdir, writeFile, symlink, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { MAX_EXCERPT_LINES } from '#core';
import { Checkout, sourceExcerpt } from '../checkout.js';

/** One place's excerpt, as the reasoning step reads it. */
async function readSourceExcerpt(root: string, file: string, line: number, endLine?: number): Promise<string | null> {
  const checkout = new Checkout(root);
  await checkout.load([file]);
  return sourceExcerpt(checkout, file, line, endLine);
}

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
  await writeFile(join(repo, 'src', 'picture.png'), Buffer.concat([Buffer.from('\x89PNG line 7\n'), Buffer.from([0, 1, 2]), Buffer.from('line 7\n'.repeat(4000))]));
  await writeFile(join(repo, 'src', 'keys.ts'), `const password = 'Vq8-rT2xLm9pZ4w';\nconnect(line7);\n`);
  await symlink('../../outside/secret.ts', join(repo, 'src', 'linked.ts'));
  await symlink('../outside', join(repo, 'linked-dir'));
});

afterAll(() => rm(base, { recursive: true, force: true }));

describe('the code at a place, read from the checkout', () => {
  it('returns the numbered line a location points at, with three lines either side', async () => {
    expect((await readSourceExcerpt(repo, 'src/a.ts', 10))!.split('\n')).toEqual(['    7 | line 7', '    8 | line 8', '    9 | line 9', '   10 | line 10', '   11 | line 11', '   12 | line 12', '   13 | line 13']);
    expect((await readSourceExcerpt(repo, 'src/a.ts', 1))!.split('\n')).toEqual(['    1 | line 1', '    2 | line 2', '    3 | line 3', '    4 | line 4']);
    expect((await readSourceExcerpt(repo, 'src/a.ts', 20))!.split('\n').at(-1)).toBe('   20 | line 20');
  });

  it('covers the whole construct when the location has a range: its end is never cut off', async () => {
    const lines = (await readSourceExcerpt(repo, 'src/a.ts', 5, 12))!.split('\n');
    expect(lines[0]).toBe('    2 | line 2');
    expect(lines.at(-1)).toBe('   15 | line 15');
    expect(lines).toHaveLength(14);
    // An end before the start, or past the file, is not a range to trust
    expect(await readSourceExcerpt(repo, 'src/a.ts', 10, 3)).toBe(await readSourceExcerpt(repo, 'src/a.ts', 10));
    expect((await readSourceExcerpt(repo, 'src/a.ts', 18, 500))!.split('\n').at(-1)).toBe('   20 | line 20');
  });

  it('shows the beginning and the end of a construct too long to show, and says which lines are left out', async () => {
    const whole = (await readSourceExcerpt(repo, 'src/long.ts', 1, 1812))!.split('\n');
    expect(whole).toHaveLength(MAX_EXCERPT_LINES);
    expect(whole[0]).toBe('    1 | row 1');
    expect(whole[46]).toBe('   47 | row 47');
    expect(whole[47]).toBe('      | … lines 48–1800 not shown …');
    expect(whole[48]).toBe(' 1801 | row 1801');
    expect(whole.at(-1)).toBe(' 1812 | row 1812'); // the file's last line: its length can be read off the excerpt
    // Exactly as many lines as fit are shown whole
    const fits = (await readSourceExcerpt(repo, 'src/long.ts', 104, 157))!.split('\n');
    expect(fits).toHaveLength(MAX_EXCERPT_LINES);
    expect(fits.some((l) => l.includes('not shown'))).toBe(false);
    expect((await readSourceExcerpt(repo, 'src/long.ts', 104, 158))!).toContain('not shown');
  });

  it('reads nothing outside the checkout: no parent paths, no symbolic links to a file or through a directory', async () => {
    expect(await readSourceExcerpt(repo, '../outside/secret.ts', 1)).toBeNull();
    expect(await readSourceExcerpt(repo, '/etc/passwd', 1)).toBeNull();
    expect(await readSourceExcerpt(repo, 'src/linked.ts', 1)).toBeNull();
    expect(await readSourceExcerpt(repo, 'linked-dir/secret.ts', 1)).toBeNull();
  });

  it('is null for a missing file, a directory, a file that is not text or a line out of range', async () => {
    expect(await readSourceExcerpt(repo, 'src/picture.png', 1)).toBeNull();
    expect(await readSourceExcerpt(repo, 'src/missing.ts', 1)).toBeNull();
    expect(await readSourceExcerpt(repo, 'src', 1)).toBeNull();
    expect(await readSourceExcerpt(repo, 'src/a.ts', 99)).toBeNull();
    expect(await readSourceExcerpt(repo, 'src/a.ts', 0)).toBeNull();
  });
});

describe('a checkout, read before the step that reads it', () => {
  it('serves what it loaded from memory, and refuses a file it never loaded rather than call it unreadable', async () => {
    const checkout = new Checkout(repo);
    await checkout.load(['src/a.ts', 'src/a.ts', 'src/missing.ts', '../outside/secret.ts']);
    expect(checkout.lines('src/a.ts')).toHaveLength(20);
    expect(checkout.lines('src/missing.ts')).toBeNull();
    expect(checkout.lines('../outside/secret.ts')).toBeNull();
    expect(sourceExcerpt(checkout, 'src/a.ts', 10)).toBe(await readSourceExcerpt(repo, 'src/a.ts', 10));
    expect(() => checkout.lines('src/long.ts')).toThrow('src/long.ts was asked for before it was read from the checkout');
  });

  it('says which files may hold a text, and never shows what is there', async () => {
    const checkout = new Checkout(repo);
    await checkout.load(['src/a.ts', 'src/keys.ts', 'src/picture.png', 'src/linked.ts', 'linked-dir/secret.ts']);
    expect([...checkout.thatMayHold('line 7')]).toEqual(['src/a.ts']);
    expect([...checkout.thatMayHold('OUTSIDE')]).toEqual([]);
    expect(checkout.thatMayHold('li').size).toBe(2); // shorter than a run of three: each file is searched
    expect(checkout.mayHold('src/a.ts', /^line 1\d$/m)).toBe(true);
    expect(checkout.mayHold('src/picture.png', 'line 7')).toBe(false);
    // A credential is found where it is written, and is not in the lines anybody is shown
    expect([...checkout.thatMayHold('rT2xLm9')]).toEqual(['src/keys.ts']);
    expect(checkout.lines('src/keys.ts')!.join('\n')).not.toContain('rT2xLm9');
    // What is read later is searched too
    await checkout.load(['src/long.ts']);
    await writeFile(join(repo, 'src', 'later.ts'), 'line 7 again\n');
    await checkout.load(['src/later.ts']);
    expect([...checkout.thatMayHold('line 7')]).toEqual(['src/a.ts', 'src/later.ts']);
  });
});
