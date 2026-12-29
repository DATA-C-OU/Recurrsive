/**
 * Git, asked about a repository without running anything the repository names.
 *
 * A repository's own configuration (`.git/config` and what it includes) can
 * name programs that git then runs: a file-system monitor when files are
 * listed, filters and hooks when a commit is checked out, a signature checker
 * when the log is read, a transport when a partial clone fetches what it
 * lacks. A clone does not carry that file over; an unpacked archive, a shared
 * directory or a mounted one does. An analysis reads a repository and never
 * runs it, so every question to git goes through here.
 *
 * What the person's own configuration says (their `~/.gitconfig`, the
 * machine's) stays as it is, Git LFS included: only what the repository
 * itself sets is answered with nothing. A file such a filter would have
 * transformed (git-crypt's, for one) is read from a commit as it is stored.
 */

import { execFile, spawn } from 'node:child_process';
import { devNull } from 'node:os';
import { promisify } from 'node:util';

const exec = promisify(execFile);

/** Always so while reading: no monitor, no hook of a checkout, no check of signatures, and a path given as it is. */
const ALWAYS: ReadonlyArray<readonly [key: string, value: string]> = [
  ['core.fsmonitor', 'false'],
  ['core.hooksPath', devNull],
  ['log.showSignature', 'false'],
  ['core.quotePath', 'false'],
];

type Setting = readonly [key: string, value: string];

/**
 * The other settings that name a program, or allow a transport that runs one, each with what answers it when the
 * repository makes it: git's own default, or nothing to run. Git writes a setting's section and name in lower case.
 */
const NAMES_A_PROGRAM: ReadonlyArray<readonly [setting: RegExp, answer: (key: string) => Setting]> = [
  [/^filter\..*\.(clean|smudge|process)$/s, (key) => [key, '']],
  [/^filter\..*\.required$/s, (key) => [key, 'false']],
  [/^core\.sshcommand$/, (key) => [key, 'ssh']],
  [/^core\.(gitproxy|askpass|alternaterefscommand)$/, (key) => [key, '']],
  [/^credential\.(.*\.)?helper$/s, (key) => [key, '']],
  [/^remote\..*\.vcs$/s, (key) => [key, '']],
  // Git keeps the first of these it reads, the repository's; it runs here only for a remote that is a path
  [/^remote\..*\.uploadpack$/s, () => ['protocol.file.allow', 'never']],
  // The transports git allows by itself run nothing the repository names
  [/^protocol\.(?!(https?|git|ssh)\.allow$)(.*\.)?allow$/s, (key) => [key, 'never']],
];

/** This process's environment, with these settings of git's in it. */
function surroundings(settings: readonly Setting[]): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = { ...process.env, GIT_CONFIG_COUNT: String(settings.length) };
  settings.forEach(([key, value], i) => {
    env[`GIT_CONFIG_KEY_${i}`] = key;
    env[`GIT_CONFIG_VALUE_${i}`] = value;
  });
  return env;
}

/** Runs git with these settings over every file's. In the environment: a `-c` option ends a name at its first "=", which a filter's can hold. */
async function run(root: string, args: readonly string[], settings: readonly Setting[], input?: string, more: NodeJS.ProcessEnv = {}): Promise<string> {
  const asked = exec('git', ['-C', root, ...args], { maxBuffer: 256 * 1024 * 1024, env: { ...surroundings(settings), ...more } });
  if (input !== undefined) {
    // A git that ended before reading all of it says why itself: the pipe it closed is not the error
    asked.child.stdin?.on('error', () => undefined);
    asked.child.stdin?.end(input);
  }
  return (await asked).stdout;
}

/** What answers the settings by which the repository itself names a program. */
async function answersTo(root: string): Promise<Setting[]> {
  // Each setting as its scope and its name, ended by a NUL: a name can hold any other character
  const listed = (await run(root, ['config', '--includes', '--show-scope', '--name-only', '-z', '--list'], ALWAYS)).split('\0');
  const answers = new Map<string, string>();
  let heard = false;
  for (let i = 0; i + 1 < listed.length; i += 2) {
    const [scope, key = ''] = [listed[i], listed[i + 1]];
    if (scope === 'command' && key === 'core.fsmonitor') heard = true;
    if (scope !== 'local' && scope !== 'worktree') continue;
    const answer = NAMES_A_PROGRAM.find(([setting]) => setting.test(key))?.[1](key);
    if (answer) answers.set(answer[0], answer[1]);
  }
  // A git that does not take settings from the environment would run what the repository names: it is not asked
  if (!heard) throw new Error('git 2.31 or later is needed to read a repository without running what its configuration names');
  return [...answers];
}

/**
 * The answer of `git <args>` in a directory, with nothing run that the repository names.
 *
 * @param input - What it reads from its standard input, where it reads any.
 * @param more - Variables of its environment.
 */
export async function git(root: string, args: readonly string[], input?: string, more?: NodeJS.ProcessEnv): Promise<string> {
  return run(root, args, [...ALWAYS, ...(await answersTo(root))], input, more);
}

/**
 * The contents of these objects, in the order they are named, each once it is
 * read: more than is held at a time. Of one the repository does not hold, null.
 */
export async function* objectsNamed(root: string, ids: readonly string[]): AsyncGenerator<Buffer | null> {
  if (ids.length === 0) return;
  const asked = spawn('git', ['-C', root, 'cat-file', '--batch'], { env: surroundings([...ALWAYS, ...(await answersTo(root))]), stdio: ['pipe', 'pipe', 'ignore'] });
  asked.stdin.on('error', () => undefined); // a git that ended early is told by what it did not say
  asked.stdin.end(`${ids.join('\n')}\n`);
  try {
    let pieces: Buffer[] = [];
    let have = 0;
    let size: number | undefined;
    const held = (): Buffer => { const all = pieces.length === 1 ? pieces[0]! : Buffer.concat(pieces); pieces = [all]; return all; };
    const leave = (rest: Buffer): void => { pieces = [rest]; have = rest.length; };
    for await (const piece of asked.stdout as AsyncIterable<Buffer>) {
      pieces.push(piece);
      have += piece.length;
      for (;;) {
        if (size === undefined) {
          const all = held();
          const end = all.indexOf(0x0a);
          if (end < 0) break;
          // "<id> blob <size>", or "<id> missing"
          const [, type, bytes] = all.toString('latin1', 0, end).split(' ');
          leave(all.subarray(end + 1));
          if (type === 'missing') { yield null; continue; }
          size = Number(bytes);
        }
        if (have < size + 1) break;
        const all = held();
        const content = all.subarray(0, size);
        leave(all.subarray(size + 1)); // each is followed by a line's end
        size = undefined;
        yield content;
      }
    }
  } finally {
    asked.kill();
  }
}

/** The one line `git <args>` answers with. */
export const gitLine = async (root: string, args: readonly string[]): Promise<string> => (await git(root, args)).trim();

/** A repository as it is on this machine: every address it knows, that of its `origin` first, and the branch it is on (null when on none). Null for what is no repository. */
export async function repositoryHere(root: string): Promise<{ addresses: string[]; branch: string | null } | null> {
  try {
    const remotes = [...(await git(root, ['remote', '-v'])).matchAll(/^(.+)\t(.+) \(fetch\)(?: \[[^\]]*\])?$/gm)].map(([, name, address]) => ({ name, address: address! }));
    const [origin, others] = [remotes.filter((r) => r.name === 'origin'), remotes.filter((r) => r.name !== 'origin')];
    return { addresses: [...origin, ...others].map((r) => r.address), branch: (await git(root, ['branch', '--show-current'])).trim() || null };
  } catch {
    return null; // no repository here
  }
}

/** Those of these commits that a repository has: it, or a copy of it, is where they were made. Nothing is fetched to find out. */
export async function commitsHere(root: string, commits: readonly string[]): Promise<Set<string>> {
  const asked = commits.filter((c) => /^[0-9a-f]{40,64}$/.test(c));
  if (asked.length === 0) return new Set();
  const answer = await git(root, ['cat-file', '--batch-check=%(objectname) %(objecttype)'], `${asked.join('\n')}\n`, { GIT_NO_LAZY_FETCH: '1' });
  return new Set([...answer.matchAll(/^([0-9a-f]+) commit$/gm)].map((m) => m[1]!));
}
