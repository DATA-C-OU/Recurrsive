/**
 * GitHub's REST API as Recurrsive uses it, for tests: the network boundary,
 * the only thing replaced. Issues are numbered and take comments and state
 * changes; blobs, trees, commits and branches are made by git itself in the
 * repository a test's git server serves, so what is opened here can be
 * cloned, read and analyzed. Every request is recorded.
 */

import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

export interface Received { method: string; path: string; body: Record<string, unknown> | null; authorization: string | undefined }

export interface GitHubApi {
  url: string;
  received: Received[];
  /** What every request, or those whose path matches, is refused with. */
  refuse: { status: number | null; message?: string; of?: RegExp };
  /** Whether it names a tree without the change it was sent. */
  keepsAnother: boolean;
  /** `owner/name` of the repositories anyone can read. */
  publicRepos: Set<string>;
  close(): void;
}

const IDENTITY = { GIT_AUTHOR_NAME: 'octo', GIT_AUTHOR_EMAIL: 'octo@example.test', GIT_COMMITTER_NAME: 'octo', GIT_COMMITTER_EMAIL: 'octo@example.test' };

/** What GitHub does in a repository, done by git in the bare one at `repository`. */
function gitData(repository: string) {
  const git = (args: string[], input?: string | Buffer, env: NodeJS.ProcessEnv = {}): string =>
    execFileSync('git', ['-C', repository, ...args], { input: input ?? '', stdio: 'pipe', env: { ...process.env, ...IDENTITY, ...env } }).toString().trim();
  return {
    blob: ({ content, encoding }: Record<string, unknown>) => ({ sha: git(['hash-object', '-w', '--stdin'], Buffer.from(String(content), encoding === 'base64' ? 'base64' : 'utf8')) }),
    tree: ({ base_tree: from, tree }: Record<string, unknown>) => {
      const dir = mkdtempSync(join(tmpdir(), 'recurrsive-index-'));
      const env = { GIT_INDEX_FILE: join(dir, 'index') };
      try {
        git(['read-tree', String(from)], undefined, env);
        for (const { path, mode, sha } of tree as Array<{ path: string; mode: string; sha: string | null }>) {
          git(sha === null ? ['update-index', '--force-remove', '--', path] : ['update-index', '--add', '--cacheinfo', `${mode},${sha},${path}`], undefined, env);
        }
        return { sha: git(['write-tree'], undefined, env) };
      } finally {
        rmSync(dir, { recursive: true, force: true });
      }
    },
    commit: ({ message, tree, parents }: Record<string, unknown>) => ({ sha: git(['commit-tree', String(tree), ...(parents as string[]).flatMap((p) => ['-p', p])], String(message)) }),
    hasRef: (ref: string) => { try { git(['rev-parse', '--verify', '--quiet', ref]); return true; } catch { return false; } },
    ref: ({ ref, sha }: Record<string, unknown>) => { git(['update-ref', String(ref), String(sha)]); return { ref }; },
    deleteRef: (ref: string) => { git(['update-ref', '-d', ref]); },
  };
}

export async function startGitHubApi(repository?: string): Promise<GitHubApi> {
  const received: Received[] = [];
  const refuse: GitHubApi['refuse'] = { status: null };
  const publicRepos = new Set<string>();
  const api: Pick<GitHubApi, 'keepsAnother'> = { keepsAnother: false };
  const data = repository === undefined ? null : gitData(repository);
  let next = 1;
  const server = createServer((req, res) => {
    let raw = '';
    req.on('data', (c: Buffer) => { raw += c.toString(); });
    req.on('end', () => {
      const [method, path] = [req.method ?? 'GET', req.url ?? '/'];
      const body = raw ? (JSON.parse(raw) as Record<string, unknown>) : null;
      received.push({ method, path, body, authorization: req.headers.authorization });
      const json = (status: number, answer?: unknown) => res.writeHead(status, { 'content-type': 'application/json' }).end(answer === undefined ? '' : JSON.stringify(answer));
      const [, repo = '', what = ''] = /^\/repos\/([^/]+\/[^/?]+)([^?]*)/.exec(path) ?? [];
      if (refuse.status && (refuse.of?.test(`${method} ${what}`) ?? true)) return json(refuse.status, { message: refuse.message ?? 'Resource not accessible by personal access token' });
      const asked = `${method} ${what}`;
      const visible = publicRepos.has(repo);
      if (asked === 'GET ') return json(200, { full_name: repo, private: !visible, visibility: visible ? 'public' : 'private', default_branch: 'main' });
      if (asked === 'POST /issues' || asked === 'POST /pulls') {
        const number = next++;
        return json(201, { number, html_url: `https://tracker.example.test/${repo}/${what === '/pulls' ? 'pull' : 'issues'}/${number}` });
      }
      if (data && body && asked === 'POST /git/blobs') return json(201, data.blob(body));
      if (data && body && asked === 'POST /git/trees') return json(201, api.keepsAnother ? { sha: body['base_tree'] } : data.tree(body));
      if (data && body && asked === 'POST /git/commits') return json(201, data.commit(body));
      if (data && body && asked === 'POST /git/refs') return data.hasRef(String(body['ref'])) ? json(422, { message: 'Reference already exists' }) : json(201, data.ref(body));
      if (data && method === 'DELETE' && what.startsWith('/git/refs/')) { data.deleteRef(what.slice('/git/'.length)); return json(204); }
      return json(method === 'POST' ? 201 : 200, method === 'GET' ? [] : {});
    });
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  return Object.assign(api, { url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, received, refuse, publicRepos, close: () => { server.close(); } });
}
