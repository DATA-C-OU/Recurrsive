/**
 * The command line a server hands out, installed as a person does it: the
 * installer fetched from a listening server and run by a shell, in a home of
 * its own. Only nodejs.org is stood in for, by an address of this machine.
 */

import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { execFile, execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync, utimesSync, writeFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import Fastify, { type FastifyInstance } from 'fastify';
import { PRODUCT } from '#core';
import { installer } from '../command-line.js';
import { registerInstallRoutes } from '../routes/install.js';

const { command } = PRODUCT;
const BIN = 'node_modules/command/dist/bin.js';
const work = mkdtempSync(join(tmpdir(), 'install-'));
const sha256 = (file: string): string => createHash('sha256').update(readFileSync(file)).digest('hex');

/** An archive as the bundler makes one, of a command line that says its version and what it was asked; `works` is whether it runs on this computer. */
function archive(name: string, version: string, works = true): string {
  const dir = join(work, name);
  const whole = join(work, `${name}-whole`);
  mkdirSync(join(whole, 'node_modules', 'command', 'dist'), { recursive: true });
  mkdirSync(join(dir, 'archive'), { recursive: true });
  writeFileSync(join(whole, BIN), `console.log(['${version}', ...process.argv.slice(2)].join(' '));\n`);
  writeFileSync(join(whole, 'check.cjs'), works ? '' : "throw new Error('needs a newer system');\n");
  const packed = join(work, `${name}.tgz`);
  execFileSync('tar', ['-czf', packed, '-C', whole, '.']);
  const sum = sha256(packed);
  const file = `${command}-${version}-${sum.slice(0, 12)}.tgz`;
  writeFileSync(join(dir, 'archive', file), readFileSync(packed));
  writeFileSync(join(dir, 'archive', 'archive.json'), JSON.stringify({ file, bytes: readFileSync(packed).length, sha256: sum, version, commit: 'a'.repeat(40), needs: '22.12.0', bin: BIN }));
  return dir;
}

const open: Array<FastifyInstance | Server> = [];
/** A server that hands out what is in a folder, listening on this machine. */
async function serving(dir: string): Promise<string> {
  const app = Fastify();
  await registerInstallRoutes(app, dir);
  await app.listen({ host: '127.0.0.1', port: 0 });
  open.push(app);
  return `http://127.0.0.1:${(app.server.address() as AddressInfo).port}`;
}

let home: string;
const launcher = (): string => join(home, '.local', 'bin', command);
const versions = (): string[] => readdirSync(join(home, '.local', 'share', command, 'versions'));

/** What a shell says and how it ends, with nothing of this machine's environment but what is given. */
function shell(line: string, env: Record<string, string> = {}): Promise<{ code: number; says: string }> {
  return new Promise((resolve) => {
    execFile('/bin/sh', ['-c', line], { cwd: home, env: { HOME: home, SHELL: '/bin/bash', PATH: `${join(process.execPath, '..')}:/usr/bin:/bin`, ...env } }, (error, stdout, stderr) => {
      resolve({ code: error ? Number(error.code) : 0, says: `${stdout}${stderr}` });
    });
  });
}
const install = (address: string, env?: Record<string, string>, flag = '') => shell(`curl -fsSL ${address}/install.sh | sh${flag && ` -s -- ${flag}`}`, env);

let first: string;
beforeAll(async () => { first = await serving(archive('first', '1.0.0')); });
beforeEach(() => { home = mkdtempSync(join(work, 'home-')); });
afterAll(async () => {
  for (const one of open) await new Promise<void>((done) => { void (one as FastifyInstance).close(() => done()); });
  rmSync(work, { recursive: true, force: true });
});

describe('installing the command line from a server', () => {
  it('takes one line, runs on the Node.js that is there, and says what comes next', async () => {
    const { code, says } = await install(first);
    expect(says).toContain(`${command} 1.0.0 (aaaaaaa) is installed.`);
    expect(says).toContain(`${command} open`);
    expect(says).not.toContain('fetching');
    expect(code).toBe(0);
    expect(await shell(`${launcher()} next 'two words'`)).toEqual({ code: 0, says: '1.0.0 next two words\n' });
    // Nothing of the way there is left behind
    expect(readdirSync(join(home, '.local', 'share', command))).toEqual(['versions']);
  });

  it('puts itself on the PATH of the next terminal, once, and only where it is not', async () => {
    writeFileSync(join(home, '.bashrc'), 'alias ll="ls -l"\n');
    const { says } = await install(first);
    await install(first);
    const startup = readFileSync(join(home, '.bashrc'), 'utf8');
    expect(startup.match(/export PATH/g)).toHaveLength(1);
    expect(says).toContain('.bashrc');
    expect((await shell(`. ./.bashrc; ${command} x`)).says).toBe('1.0.0 x\n');

    const there = await install(first, { PATH: `${join(home, '.local', 'bin')}:${join(process.execPath, '..')}:/usr/bin:/bin`, SHELL: '/bin/zsh' });
    expect(there.says).not.toContain('PATH');
    expect(existsSync(join(home, '.zshrc'))).toBe(false);
  });

  it('tells the next steps of a pipeline, and writes in no startup file there', async () => {
    writeFileSync(join(home, 'path'), '');
    await install(first, { CI: 'true', GITHUB_PATH: join(home, 'path') });
    expect(readFileSync(join(home, 'path'), 'utf8')).toBe(`${join(home, '.local', 'bin')}\n`);
    expect((await install(first, { CI: 'true' })).says).toContain(launcher());
    expect(existsSync(join(home, '.bashrc'))).toBe(false);
  });

  it('brings it up to date, and clears away what is older than a day', async () => {
    await install(first);
    const [old] = versions();
    await install(await serving(archive('second', '1.1.0')));
    expect((await shell(launcher())).says).toBe('1.1.0\n');
    expect(versions()).toHaveLength(2); // something may still be running
    utimesSync(join(home, '.local', 'share', command, 'versions', old!), 0, 0);
    await install(await serving(archive('third', '1.2.0')));
    expect(versions()).toHaveLength(2);
    expect(versions()).not.toContain(old);
  });

  it('leaves what works in place when the new one does not run here, or is not what it was said to be', async () => {
    await install(first);
    const broken = await install(await serving(archive('broken', '2.0.0', false)));
    expect(broken).toMatchObject({ code: 1, says: expect.stringContaining('does not run on this computer, so nothing was changed') });

    const dir = archive('altered', '2.1.0');
    const altered = await serving(dir);
    const file = readdirSync(join(dir, 'archive')).find((f) => f.endsWith('.tgz'))!;
    const whole = readFileSync(join(dir, 'archive', file));
    whole[whole.length - 1]! ^= 1;
    writeFileSync(join(dir, 'archive', file), whole);
    expect(await install(altered)).toMatchObject({ code: 1, says: expect.stringContaining('is not what it says it gives') });

    expect((await shell(launcher())).says).toBe('1.0.0\n');
    expect(versions()).toHaveLength(1);
  });

  it('never writes over a program it did not put there', async () => {
    mkdirSync(join(home, '.local', 'bin'), { recursive: true });
    writeFileSync(launcher(), '#!/bin/sh\necho mine\n');
    chmodSync(launcher(), 0o755);
    expect(await install(first)).toMatchObject({ code: 1, says: expect.stringContaining('this did not put there') });
    await install(first, {}, '--remove');
    expect((await shell(launcher())).says).toBe('mine\n');
  });

  it('is taken away with one line, and leaves the startup file as it was', async () => {
    writeFileSync(join(home, '.bashrc'), 'alias ll="ls -l"\n');
    await install(first);
    expect(await install(first, {}, '--remove')).toMatchObject({ code: 0, says: expect.stringContaining('is removed') });
    expect(existsSync(launcher())).toBe(false);
    expect(existsSync(join(home, '.local', 'share', command))).toBe(false);
    expect(readFileSync(join(home, '.bashrc'), 'utf8')).toBe('alias ll="ls -l"\n');

    // and none where there was none
    await install(first, { SHELL: '/bin/zsh' });
    expect(existsSync(join(home, '.zshrc'))).toBe(true);
    await install(first, { SHELL: '/bin/zsh' }, '--remove');
    expect(existsSync(join(home, '.zshrc'))).toBe(false);
  });

  it('says what to do when the Node.js it ran on is gone', async () => {
    const node = join(home, 'node');
    symlinkSync(process.execPath, node);
    await install(first);
    writeFileSync(launcher(), readFileSync(launcher(), 'utf8').replace(/^node='.*'$/m, `node='${join(home, 'gone')}'`));
    expect((await shell(launcher())).says).toBe('1.0.0\n'); // the one on the PATH
    expect(await shell(launcher(), { PATH: '/nowhere' })).toMatchObject({ code: 127, says: expect.stringContaining(`curl -fsSL ${first}/install.sh | sh`) });
  });
});

describe('where there is no Node.js', () => {
  const release = `node-v${process.versions.node}-${process.platform}-${process.arch}`;
  let tools: string;
  let mirror: string;
  let sums: string;

  beforeAll(async () => {
    // What a computer without Node.js has: these, and nothing else on its PATH
    tools = join(work, 'tools');
    mkdirSync(tools);
    for (const tool of ['sh', 'uname', 'curl', 'tar', 'gzip', 'sha256sum', 'shasum', 'grep', 'cut', 'mkdir', 'mktemp', 'rm', 'mv', 'cat', 'chmod', 'find', 'ls', 'dirname', 'sysctl']) {
      const at = ['/usr/bin', '/bin', '/usr/sbin'].map((dir) => join(dir, tool)).find(existsSync);
      if (at) symlinkSync(at, join(tools, tool));
    }
    mkdirSync(join(work, release, 'bin'), { recursive: true });
    writeFileSync(join(work, release, 'bin', 'node'), `#!/bin/sh\nexec '${process.execPath}' "$@"\n`);
    chmodSync(join(work, release, 'bin', 'node'), 0o755);
    writeFileSync(join(work, release, 'LICENSE'), 'its license');
    execFileSync('tar', ['-czf', join(work, 'node.tgz'), '-C', work, release]);
    sums = `${'0'.repeat(64)}  another.tar.gz\n${sha256(join(work, 'node.tgz'))}  ${release}.tar.gz\n`;
    const standIn = createServer((request, response) => {
      if (request.url === `/v${process.versions.node}/SHASUMS256.txt`) response.end(sums);
      else if (request.url === `/v${process.versions.node}/${release}.tar.gz`) response.end(readFileSync(join(work, 'node.tgz')));
      else response.writeHead(404).end();
    });
    await new Promise<void>((done) => { standIn.listen(0, '127.0.0.1', done); });
    open.push(standIn);
    mirror = `http://127.0.0.1:${(standIn.address() as AddressInfo).port}`;
  });

  it('fetches one for itself, checks it, and keeps it where it is not anybody else’s', async () => {
    const env = { PATH: tools, NODEJS_ORG_MIRROR: mirror };
    const { code, says } = await install(first, env);
    expect(says).toContain(`fetching ${process.versions.node} from ${mirror}`);
    expect(code).toBe(0);
    expect((await shell(`${launcher()} here`, env)).says).toBe('1.0.0 here\n');
    expect(existsSync(join(home, '.local', 'share', command, 'node', process.versions.node, 'LICENSE'))).toBe(true);
    // Again, it is there
    expect((await install(first, env)).says).not.toContain('fetching');
  });

  it('installs nothing from a Node.js that is not what the published sums say', async () => {
    const right = sums;
    sums = `${'0'.repeat(64)}  ${release}.tar.gz\n`;
    const { code, says } = await install(first, { PATH: tools, NODEJS_ORG_MIRROR: mirror });
    sums = right;
    expect(says).toContain('is not what its sums say. Nothing was installed.');
    expect(code).toBe(1);
    expect(existsSync(launcher())).toBe(false);
  });
});

describe('what a server hands out', () => {
  it('is its own archive, by its own name', async () => {
    const script = await (await fetch(`${first}/install.sh`)).text();
    const [, file] = /^archive='(.+)'$/m.exec(script) ?? [];
    const answer = await fetch(`${first}/install/${file}`);
    expect(answer.headers.get('content-type')).toBe('application/gzip');
    expect(answer.headers.get('cache-control')).toContain('immutable');
    expect((await answer.arrayBuffer()).byteLength).toBe(Number(answer.headers.get('content-length')));
    for (const other of [`${command}-0.0.1-000000000000.tgz`, 'archive.json', '..%2F..%2Fpackage.json']) expect((await fetch(`${first}/install/${other}`)).status).toBe(404);
  });

  it('is text to read, with nothing left to fill in and nobody’s address in it but the server’s', async () => {
    for (const which of ['install.sh', 'install.ps1']) {
      const answer = await fetch(`${first}/${which}`);
      expect(answer.headers.get('content-type')).toBe('text/plain; charset=utf-8');
      const text = await answer.text();
      expect(text).not.toMatch(/@[a-z0-9]+@/);
      expect(text).toContain(`${first}/${which}`);
    }
  });

  it('puts no address in a program that could say something else to a shell', () => {
    const some = { file: 'f.tgz', bytes: 1, sha256: '0', version: '1', commit: null, needs: '22.12.0', bin: BIN };
    for (const address of ["http://a'; rm -rf /; '", 'http://a$(id)', 'http://a/b', 'ftp://a']) {
      expect(installer('install.sh', address, some)).toMatch(/^echo '[^']+' >&2\nexit 1\n$/);
      expect(installer('install.ps1', address, some)).toMatch(/^throw '[^']+'\n$/);
    }
    for (const address of ['http://localhost:3000', 'https://a-b.example.com', 'http://[::1]:3000']) expect(installer('install.sh', address, some)).toContain(`address='${address}'`);
  });

  it('says what to do where the server runs from its source and has none', async () => {
    const empty = await serving(join(work, 'nothing'));
    expect(await install(empty)).toMatchObject({ code: 1, says: expect.stringContaining('scripts/packages.mjs bundle') });
  });
});
