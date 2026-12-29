import { describe, it, expect, beforeAll, afterAll, afterEach } from 'vitest';
import { mkdtemp, mkdir, rm, symlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { checkLocalPath, cloneRoot, isWithin } from '../security/paths.js';
import { PRODUCT } from '#core';

let base = '';
const saved = process.env[PRODUCT.setting('ALLOWED_PATHS')];

beforeAll(async () => {
  base = await mkdtemp(join(tmpdir(), 'paths-'));
  await mkdir(join(base, 'repos', 'app'), { recursive: true });
  await mkdir(join(base, 'repos-private'), { recursive: true });
  await mkdir(join(base, 'secret'), { recursive: true });
  await symlink(join(base, 'secret'), join(base, 'repos', 'escape'));
});

afterEach(() => {
  if (saved === undefined) delete process.env[PRODUCT.setting('ALLOWED_PATHS')];
  else process.env[PRODUCT.setting('ALLOWED_PATHS')] = saved;
});

afterAll(async () => {
  await rm(base, { recursive: true, force: true });
});

describe('local path policy', () => {
  it('refuses every local path when no root is configured', async () => {
    delete process.env[PRODUCT.setting('ALLOWED_PATHS')];
    const r = await checkLocalPath(join(base, 'repos', 'app'));
    expect(r).toMatchObject({ ok: false });
    expect(!r.ok && r.reason).toMatch(new RegExp(`${PRODUCT.setting('ALLOWED_PATHS')}`));
  });

  it('allows paths inside a root, per path segment', async () => {
    process.env[PRODUCT.setting('ALLOWED_PATHS')] = join(base, 'repos');
    expect((await checkLocalPath(join(base, 'repos', 'app'))).ok).toBe(true);
    expect((await checkLocalPath(join(base, 'repos-private'))).ok).toBe(false);
    expect((await checkLocalPath(join(base, 'repos', '..', 'secret'))).ok).toBe(false);
  });

  it('resolves symlinks before checking', async () => {
    process.env[PRODUCT.setting('ALLOWED_PATHS')] = join(base, 'repos');
    expect((await checkLocalPath(join(base, 'repos', 'escape'))).ok).toBe(false);
  });

  it('rejects relative and missing paths', async () => {
    process.env[PRODUCT.setting('ALLOWED_PATHS')] = join(base, 'repos');
    expect((await checkLocalPath('repos/app')).ok).toBe(false);
    expect((await checkLocalPath(join(base, 'repos', 'missing'))).ok).toBe(false);
  });

  it('isWithin is segment-aware and clones live under the clone root', () => {
    expect(isWithin('/srv/repos', '/srv/repos/a')).toBe(true);
    expect(isWithin('/srv/repos', '/srv/repos')).toBe(true);
    expect(isWithin('/srv/repos', '/srv/repos-private')).toBe(false);
    expect(isWithin('/srv/repos', '/srv')).toBe(false);
    expect(cloneRoot()).toMatch(new RegExp(`${PRODUCT.id}-repos$`));
  });
});
