import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { mkdtemp, mkdir, writeFile, symlink, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { readSourceExcerpt } from '../excerpt.js';

let base = '';
let repo = '';

beforeAll(async () => {
  base = await mkdtemp(join(tmpdir(), 'excerpt-'));
  repo = join(base, 'repo');
  await mkdir(join(repo, 'src'), { recursive: true });
  await mkdir(join(base, 'outside'));
  await writeFile(join(base, 'outside', 'secret.ts'), 'OUTSIDE-THE-CHECKOUT\n');
  await writeFile(join(repo, 'src', 'a.ts'), Array.from({ length: 20 }, (_, i) => `line ${i + 1}`).join('\n'));
  await symlink('../../outside/secret.ts', join(repo, 'src', 'linked.ts'));
  await symlink('../outside', join(repo, 'linked-dir'));
});

afterAll(() => rm(base, { recursive: true, force: true }));

describe('readSourceExcerpt', () => {
  it('returns numbered lines around a location', () => {
    expect(readSourceExcerpt(repo, 'src/a.ts', 10, 2)!.split('\n')).toEqual(['    8 | line 8', '    9 | line 9', '   10 | line 10', '   11 | line 11', '   12 | line 12']);
    expect(readSourceExcerpt(repo, 'src/a.ts', 1, 1)!.split('\n')).toEqual(['    1 | line 1', '    2 | line 2']);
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
