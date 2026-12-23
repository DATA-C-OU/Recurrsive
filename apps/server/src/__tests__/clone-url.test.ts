/**
 * What the server clones: a git URL it can clone, never a string that only
 * looks like one. Found by a security review: `https:/github.com/../../data`
 * failed the git-URL test (no `://`), was resolved as a local path, and the
 * clone step removed that directory (the server's data) before git refused
 * the URL. Every entry point now uses one definition of a cloneable URL, and
 * the clone step never touches anything outside the clone root.
 */

import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { mkdtemp, mkdir, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';
import type { FastifyInstance } from 'fastify';
import { createServer } from '../index.js';
import { gitUrlProblem, repositoryProblem } from '../project-records.js';
import { cloneRepository } from '../checkout.js';
import { signIn } from './helpers/sign-in.js';

const analyst = { authorization: `Bearer ${(await signIn('analyst', 'clone-url-analyst')).token}` };
let app: FastifyInstance;
let victim = '';

beforeAll(async () => {
  // A directory the attack would reach: inside the working directory, as /app/data is for /app
  victim = await mkdtemp(join(process.cwd(), '.clone-url-victim-'));
  await mkdir(join(victim, 'data'));
  await writeFile(join(victim, 'data', 'recurrsive.db'), 'store');
  app = await createServer({ logger: false, rateLimitMax: 0 });
  await app.ready();
});

afterAll(async () => {
  await app.close();
  await rm(victim, { recursive: true, force: true });
});

describe('gitUrlProblem', () => {
  it('accepts an https URL with a host and a repository path', () => {
    expect(gitUrlProblem('https://github.com/DATA-C-OU/Recurrsive.git')).toBeNull();
    expect(gitUrlProblem('https://gitlab.example.com/group/sub/repo')).toBeNull();
  });

  it('refuses everything else, URL look-alikes first', () => {
    for (const bad of [
      'https:/github.com/../../data', // read by a URL parser as https://github.com/data, by path.resolve as ./data
      'https:github.com/../data',
      'https:///data',
      'file:///etc',
      'ssh://git@github.com/a/b.git',
      'git@github.com:a/b.git',
      'ext::sh -c touch% /tmp/x',
      '--upload-pack=touch /tmp/x',
      '/srv/repos/app',
      'https://github.com',
      'https://github.com/',
      'https://user:secret@github.com/a/b.git',
      'https://github.com/a b',
      'https://github.com/a\nb',
    ]) {
      expect(gitUrlProblem(bad), bad).not.toBeNull();
    }
  });

  it('takes a repository with a scheme for a URL and holds it to the same rule; only a plain path is a local directory', () => {
    expect(repositoryProblem('https:/github.com/../../data')).not.toBeNull();
    expect(repositoryProblem('file:///etc')).not.toBeNull();
    expect(repositoryProblem('https://github.com/a/b')).toBeNull();
    expect(repositoryProblem('/srv/repos/app')).toBeNull();
    expect(repositoryProblem('C:\\repos\\app')).toBeNull();
  });
});

describe('a URL look-alike never reaches the file system', () => {
  it('is refused by the analysis route, and the directory it points at is still there', async () => {
    const target = relative(process.cwd(), join(victim, 'data'));
    const res = await app.inject({ method: 'POST', url: '/api/v1/analyze', headers: analyst, payload: { gitUrl: `https:/github.com/../../${target}` } });
    expect(res.statusCode, res.body).toBe(400);
    expect(res.json().message).toMatch(/^"gitUrl" is not an http\(s\):\/\/ URL\.$/);
    expect((await stat(join(victim, 'data', 'recurrsive.db'))).isFile()).toBe(true);
  });

  it('is refused by project creation', async () => {
    const admin = { authorization: `Bearer ${(await signIn('admin', 'clone-url-admin')).token}` };
    const res = await app.inject({ method: 'POST', url: '/api/v1/projects', headers: admin, payload: { name: 'look-alike', repository: 'https:/github.com/../../data' } });
    expect(res.statusCode, res.body).toBe(400);
    expect(res.json().message).toMatch(/^"repository" is not an http\(s\):\/\/ URL\.$/);
  });

  it('is refused by the clone step itself, before anything is removed', async () => {
    const target = relative(process.cwd(), join(victim, 'data'));
    await expect(cloneRepository(`https:/github.com/../../${target}`)).rejects.toThrow(/not an http\(s\):\/\/ URL/);
    expect((await stat(join(victim, 'data', 'recurrsive.db'))).isFile()).toBe(true);
  });
});
