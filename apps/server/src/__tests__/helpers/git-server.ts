/**
 * A real git server for tests: git's own http-backend behind HTTPS (a
 * throwaway certificate trusted only through GIT_SSL_CAINFO), optionally with
 * Basic auth. Serves one repository, `app.git`, made from `files`.
 */

import { execFileSync, spawn } from 'node:child_process';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { createServer, type Server } from 'node:https';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

export interface GitServer {
  /** host:port */
  host: string;
  /** https://host:port/app.git (or the path asked for, `org/app.git`) */
  url: string;
  /** Where the served repository is: a bare one. */
  repository: string;
  /** Commit new content to a branch of the served repository (main by default; a new branch starts from main). */
  commit(files: Record<string, string>, message: string, branch?: string): Promise<void>;
  close(): Promise<void>;
}

const IDENTITY = { GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@t', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@t' };

export async function startGitServer(files: Record<string, string>, auth?: { username: string; token: string }, path = 'app.git'): Promise<GitServer> {
  const dir = await mkdtemp(join(tmpdir(), 'recurrsive-git-'));
  const work = join(dir, 'work');
  const git = (args: string[], cwd: string) => execFileSync('git', args, { cwd, stdio: 'pipe', env: { ...process.env, ...IDENTITY } });
  const write = async (content: Record<string, string>) => {
    for (const [path, text] of Object.entries(content)) {
      await mkdir(dirname(join(work, path)), { recursive: true });
      await writeFile(join(work, path), text);
    }
  };
  await mkdir(work, { recursive: true });
  await write(files);
  git(['init', '-q', '-b', 'main'], work);
  git(['add', '.'], work);
  git(['commit', '-q', '-m', 'init'], work);
  git(['clone', '-q', '--bare', work, join(dir, 'repos', path)], dir);
  git(['remote', 'add', 'origin', join(dir, 'repos', path)], work);
  // As GitHub and GitLab serve one: clones without older contents, and the contents a clone names
  git(['config', 'uploadpack.allowFilter', 'true'], join(dir, 'repos', path));
  git(['config', 'uploadpack.allowAnySHA1InWant', 'true'], join(dir, 'repos', path));

  execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '1', '-subj', '/CN=127.0.0.1',
    '-addext', 'subjectAltName=IP:127.0.0.1', '-keyout', join(dir, 'key.pem'), '-out', join(dir, 'cert.pem')], { stdio: 'pipe' });
  process.env['GIT_SSL_CAINFO'] = join(dir, 'cert.pem');

  const expected = auth ? `Basic ${Buffer.from(`${auth.username}:${auth.token}`).toString('base64')}` : null;
  const server: Server = createServer({ key: await readFile(join(dir, 'key.pem')), cert: await readFile(join(dir, 'cert.pem')) }, (req, res) => {
    if (expected && req.headers.authorization !== expected) {
      res.writeHead(401, { 'WWW-Authenticate': 'Basic realm="git"' }).end('authentication required');
      return;
    }
    const url = new URL(req.url ?? '/', 'https://x');
    const cgi = spawn('git', ['http-backend'], {
      env: {
        ...process.env, GIT_PROJECT_ROOT: join(dir, 'repos'), GIT_HTTP_EXPORT_ALL: '1', PATH_INFO: url.pathname,
        QUERY_STRING: url.search.slice(1), REQUEST_METHOD: req.method ?? 'GET', CONTENT_TYPE: req.headers['content-type'] ?? '',
        REMOTE_USER: auth?.username ?? 'anonymous', REMOTE_ADDR: '127.0.0.1',
      },
    });
    req.pipe(cgi.stdin);
    const chunks: Buffer[] = [];
    cgi.stdout.on('data', (c: Buffer) => chunks.push(c));
    cgi.on('close', () => {
      const out = Buffer.concat(chunks);
      const split = out.indexOf('\r\n\r\n');
      const headers: Record<string, string> = {};
      let status = 200;
      for (const line of out.subarray(0, split).toString().split('\r\n')) {
        const [k = '', ...v] = line.split(':');
        if (k.toLowerCase() === 'status') status = parseInt(v.join(':').trim(), 10);
        else headers[k] = v.join(':').trim();
      }
      res.writeHead(status, headers).end(out.subarray(split + 4));
    });
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  const host = `127.0.0.1:${(server.address() as AddressInfo).port}`;

  return {
    host,
    url: `https://${host}/${path}`,
    repository: join(dir, 'repos', path),
    async commit(content, message, branch = 'main') {
      if (branch !== 'main') git(['checkout', '-q', '-B', branch, 'main'], work);
      await write(content);
      git(['add', '.'], work);
      git(['commit', '-q', '-m', message], work);
      git(['push', '-q', 'origin', branch], work);
      if (branch !== 'main') git(['checkout', '-q', 'main'], work);
    },
    async close() {
      server.close();
      delete process.env['GIT_SSL_CAINFO'];
      await rm(dir, { recursive: true, force: true });
    },
  };
}
