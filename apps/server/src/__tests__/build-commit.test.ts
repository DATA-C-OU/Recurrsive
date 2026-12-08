/**
 * The server says which commit it was built from, when its build recorded
 * it: what a deploy is checked against.
 */

import { describe, it, expect, afterEach } from 'vitest';
import { createServer } from '../index.js';
import { buildCommit } from '../routes/health.js';

const SHA = '0a76f77e9fb4f661acd511df4ab7530f3874a97e';

describe('the commit a server was built from', () => {
  const before = process.env['RECURRSIVE_BUILD_COMMIT'];
  afterEach(() => {
    if (before === undefined) delete process.env['RECURRSIVE_BUILD_COMMIT'];
    else process.env['RECURRSIVE_BUILD_COMMIT'] = before;
  });

  it('is what the build recorded, and nothing when it recorded nothing or something that is not a commit', () => {
    expect(buildCommit({ RECURRSIVE_BUILD_COMMIT: SHA })).toBe(SHA);
    expect(buildCommit({ RECURRSIVE_BUILD_COMMIT: ` ${SHA.slice(0, 7)}\n` })).toBe(SHA.slice(0, 7));
    expect(buildCommit({})).toBeNull();
    expect(buildCommit({ RECURRSIVE_BUILD_COMMIT: '' })).toBeNull();
    for (const notOne of ['main', 'v0.5.7', 'abc', `${SHA}0`, '<script>']) expect(buildCommit({ RECURRSIVE_BUILD_COMMIT: notOne }), notOne).toBeNull();
  });

  it('is in the liveness answer anyone may read, beside the version', async () => {
    const app = await createServer({ logger: false, rateLimitMax: 0 });
    try {
      process.env['RECURRSIVE_BUILD_COMMIT'] = SHA;
      const built = (await app.inject({ method: 'GET', url: '/health' })).json();
      expect(built).toMatchObject({ status: 'ok', commit: SHA });
      expect(built.version).toEqual(expect.any(String));
      delete process.env['RECURRSIVE_BUILD_COMMIT'];
      expect((await app.inject({ method: 'GET', url: '/health' })).json()).toMatchObject({ status: 'ok', commit: null });
    } finally {
      await app.close();
    }
  });
});
