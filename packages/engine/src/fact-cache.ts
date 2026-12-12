/**
 * The facts of each file, kept from one analysis to the next. Extracting a
 * file's facts reads it alone (its path and its content; no other file, no
 * type checker), and it is most of an analysis's time: on a repository of
 * 2,699 files, 9.9 s of 11. A file whose content has not changed gives the
 * same facts, so they are kept under a key made of what produced them: the
 * extraction's own code (this package's extractors, the core they use, the
 * parser's version), the file's path and its content. Change any of them and
 * the file is read again: no version to remember to bump.
 *
 * A cache is a file. It holds the facts the last analysis used and nothing
 * else, so a deleted or changed file's facts leave it at the next save.
 */

import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { TsFileFacts } from './extract/typescript.js';

let version: string | undefined;

/**
 * The code a file's facts come from: every module of the extractors, of the
 * core they use, and the parser's version, hashed the first time a cache is
 * used (importing the engine reads nothing).
 */
export function extractorVersion(): string {
  version ??= hashOfExtraction();
  return version;
}

function hashOfExtraction(): string {
  const hash = createHash('sha256');
  const add = (dir: string): void => {
    for (const name of readdirSync(dir, { recursive: true, encoding: 'utf8' }).sort()) {
      if (/\.(js|ts)$/.test(name) && !name.endsWith('.d.ts')) hash.update(name).update(readFileSync(join(dir, name)));
    }
  };
  add(join(dirname(fileURLToPath(import.meta.url)), 'extract'));
  add(dirname(fileURLToPath(import.meta.resolve('@recurrsive/core'))));
  hash.update(String((createRequire(import.meta.url)('typescript/package.json') as { version: string }).version));
  return hash.digest('hex').slice(0, 16);
}

/** Facts as a cache file keeps them: as extracted, before anything across files was resolved, with the set of frameworks as a list. */
type KeptFacts = Omit<TsFileFacts, 'frameworks'> & { frameworks: string[] };

interface CacheFile {
  version: string;
  entries: Record<string, KeptFacts>;
}

/** Facts of files by their content, from one analysis to the next. */
export interface FactCache {
  /** The facts of this file as it is now, when they were kept; a fresh copy each time. */
  get(path: string, content: string): TsFileFacts | undefined;
  /** Keeps the facts of this file as it is now (a copy: what is done to them afterwards does not reach the cache). */
  set(path: string, content: string, facts: TsFileFacts): void;
}

const keyOf = (path: string, content: string): string =>
  createHash('sha256').update(extractorVersion()).update('\0').update(path).update('\0').update(content).digest('hex');

/** A cache kept in one file. `open` reads it (a missing, unreadable or older one is empty), `save` writes what this analysis used. */
export class FileFactCache implements FactCache {
  /** Files whose facts were kept. */
  reused = 0;
  /** Files read again. */
  extracted = 0;
  private readonly used = new Map<string, KeptFacts>();

  private constructor(private readonly file: string, private readonly kept: Map<string, KeptFacts>) {}

  static async open(file: string): Promise<FileFactCache> {
    let kept = new Map<string, KeptFacts>();
    try {
      const data = JSON.parse(await readFile(file, 'utf8')) as CacheFile;
      if (data.version === extractorVersion()) kept = new Map(Object.entries(data.entries));
    } catch {
      // none yet, or not one this code can read: every file is read
    }
    return new FileFactCache(file, kept);
  }

  get(path: string, content: string): TsFileFacts | undefined {
    const key = keyOf(path, content);
    const facts = this.kept.get(key);
    if (!facts) return undefined;
    this.reused++;
    this.used.set(key, facts);
    const copy = structuredClone(facts);
    return { ...copy, frameworks: new Set(copy.frameworks) };
  }

  set(path: string, content: string, facts: TsFileFacts): void {
    this.extracted++;
    this.used.set(keyOf(path, content), structuredClone({ ...facts, frameworks: [...facts.frameworks] }));
  }

  /** Writes the facts this analysis used, and nothing else, in place of the file (written aside, then moved). */
  async save(): Promise<void> {
    const data: CacheFile = { version: extractorVersion(), entries: Object.fromEntries(this.used) };
    await mkdir(dirname(this.file), { recursive: true });
    const aside = `${this.file}.${process.pid}.tmp`;
    await writeFile(aside, JSON.stringify(data));
    await rename(aside, this.file);
  }
}

/** Where a person's own tools (the CLI, MCP) keep a repository's facts: the user's cache directory, never the repository. */
export function userFactCacheFile(repository: string): string {
  const base = process.env['XDG_CACHE_HOME'] || join(homedir(), '.cache');
  return join(base, 'recurrsive', 'facts', `${createHash('sha256').update(repository).digest('hex').slice(0, 16)}.json`);
}
