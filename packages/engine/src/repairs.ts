/**
 * Repairs that did not reach every copy of what they repaired: lines a fix
 * wrote anew, as they were before it, still standing somewhere else in the
 * project with the same code around them.
 *
 * Code is copied, and a fault in it with it; whoever repairs one copy is
 * told of no other. The history knows: each repair says which lines were
 * wrong, and those lines are looked for in the files as they are today (the
 * search ReDeBug makes for patches never applied: Jang, Agrawal and Brumley,
 * 2012). Lines are compared as text, so this holds for every language the
 * project is written in, read by a parser or not.
 *
 * What is found is two things anyone can check today, both in the files as
 * they are: the repaired place still has its repair, and the other still has
 * the code from before it. Whether the other is wrong too is for whoever
 * knows the code to say: most copies are, some differ on purpose.
 */

import { batchProcess, inTextOrder, isProgrammingLanguage } from '#core';
import type { FactLocation, FileFact, FileRole, MissedRepairFact } from '#core';
import { git } from './git.js';
import { languageOf, roleOf } from './inventory.js';

/** A file a repairing commit wrote: under the name it had then, and the one it has now. */
export interface RepairedFile {
  /** The commit, by its place among those read, and its full id. */
  commit: number;
  id: string;
  path: string;
  now: string;
}

/** Unchanged lines asked for on each side of a change: comments and blank lines among them are not counted, so more than are used. */
const CONTEXT = 12;
/** Lines around a change that say where it is, on one side and the other. A copy may begin or end right beside the change, so one side may give what the other has not. */
const SHAPES: ReadonlyArray<readonly [above: number, below: number]> = [[3, 3], [1, 5], [5, 1]];
/** Changes with this many unchanged lines between them, or fewer, are one. */
const ONE_CHANGE = 3;
/** Lines with two words or more that the code before a repair has at least: fewer are found by chance. */
const SAYS_AT_LEAST = 5;
/** Lines the code since a repair has at least: one or two stand in a file whatever became of the repair. */
const STANDS_AT_LEAST = 3;
/** Lines one after another around the change that are the same in both places: with fewer, two places look alike and are no copies. */
const ALIKE_AT_LEAST = 9;
/** Of this many lines on each side of the repaired place, the share that the other has near it too: a copy, and not a phrase the project often writes. */
const AROUND = 20;
const SHARED_AT_LEAST = 0.6;
/** Code written in more places than this is how the project writes it, and a repair of one of them departed from it. */
const LEFT_AT_MOST = 10;
/** Files of commits in one question to git, and questions asked side by side: what their answers can hold is bounded. */
const FILES_ASKED = 64;
const ASKED_AT_ONCE = 4;

const NOT_ASKED: ReadonlySet<FileRole> = new Set<FileRole>(['test', 'fixture', 'example', 'generated', 'vendored', 'docs', 'migration', 'asset']);
/** What is no programming language and is written by hand as code is: queries, scripts, containers, markup, templates, styles, and the workflows of a CI. */
const WRITTEN_AS_CODE = /\.(sql|sh|bash|zsh|html?|css|scss|sass|less|hbs|ejs|erb|haml|slim|jinja2?|j2|twig|njk|liquid|tmpl|gohtml|ruby)$|(^|\/)([^/]*\.)?dockerfile([.-][^/]*)?$|(^|\/)\.github\/(workflows|actions)\/|(^|\/)\.gitlab-ci[^/]*$/i;
/** By whatever name their directory goes: the changes of a database one after another, each kept as it was the day it was written, and the texts of a language. */
const NO_COPIES_IN = /(^|\/)([^/]*migrat[^/]*|l10n|i18n|locales?|translations)\//i;

/** Whether a repair of a file, and a copy left in it, is worth a word: code the project maintains. */
export const isMaintained = ({ path, role, language }: Pick<FileFact, 'path' | 'role' | 'language'>): boolean =>
  !NOT_ASKED.has(role) && (isProgrammingLanguage(language) || WRITTEN_AS_CODE.test(path)) && !NO_COPIES_IN.test(path);

/** Whether a repair of a file could have missed a copy, by its path alone: what is asked of a repository before its files are read, and so of every analysis of it. */
export function canMiss({ now }: RepairedFile): boolean {
  const language = languageOf(now);
  return isMaintained({ path: now, language, role: roleOf(now, language) });
}

/** What one part of a project is written for and another is not: a database, by its path or by the function it is in; a system, by its path. The same code for two of them differs on purpose. */
const DATABASES = 'mysql|mariadb|postgres(?:ql)?|pg|sqlite3?|mssql|sqlserver|oracle|cockroach(?:db)?|clickhouse|mongo(?:db)?|redis';
const DATABASE = new RegExp(`(?<![a-z])(${DATABASES})(?![a-z])`, 'g');
const DATABASE_OR_SYSTEM = new RegExp(`(?<![a-z])(${DATABASES}|linux|darwin|macos|windows|win32|freebsd|android|ios|native|web)(?![a-z])`, 'g');
const namedIn = (text: string, names: RegExp): string => [...new Set(text.replace(/(?<=[a-z])(?=[A-Z])/g, ' ').toLowerCase().match(names))].sort().join();

/** The words of a path or some code, one of several the same as the many: `boards` in `teams/boards/route.ts` and in `getTeamBoards`. */
const wordsOf = (text: string): Set<string> => new Set((text.replace(/(?<=[a-z])(?=[A-Z])/g, ' ').toLowerCase().match(/[a-z]{3,}/g) ?? []).map((word) => word.replace(/s$/, '')));

/**
 * Whether what a repair wrote is the repaired place's own name for what the
 * other calls by its own: a copy that still said `getPixels` beside
 * `boards/` was wrong, and what it was copied from, in `pixels/`, is right.
 */
function isAdapted(repaired: string, right: readonly string[], left: string, wrong: readonly string[]): boolean {
  const [here, there] = [wordsOf(repaired), wordsOf(left)];
  const names = (lines: readonly string[], path: ReadonlySet<string>, other: ReadonlySet<string>): boolean => [...wordsOf(lines.join(' '))].some((word) => path.has(word) && !other.has(word));
  return names(right, here, there) && names(wrong, there, here);
}

/** A line that is a comment and nothing else, in any language: copies are told by their code. */
const COMMENT = /^(\/\/|#(?![[!]|\w)|\*([\s/]|$)|\/\*|--\s|<!--|"""|''')/;
/** A line that says what a file loads: written alike at the top of many files, and what a repair adds there says nothing of the others. */
const LOADS = /^(import\b|from\s+\S+\s+import\b|export\s.*\bfrom\s*['"]|\}\s*from\s*['"]|use\s+[\w\\:{]|using\s+[\w.=\s]+;|#include\b|require(_once|_relative)?\b|(const|let|var)\s.*=\s*require\(|package\s+[\w.]+;?$|([\w.]+\s+)?"[\w./~-]+"$)/;
/** A line that writes to a log: what a program says of itself is not what it does. */
const LOGS = /^(this\.|self\.|_)?(log(ger)?|console)\b[\w.]*\(/i;

const inOneSpace = (line: string): string => line.trim().replace(/\s+/g, ' ');
const saysSomething = (line: string): boolean => line !== '' && !COMMENT.test(line) && !LOADS.test(line);
/** Whether a line has two words or more: a lone brace or `return` tells no place from another. */
const tellsApart = (line: string): boolean => (line.match(/[\p{L}\p{N}_]{2,}/gu) ?? []).length >= 2;
/** Some lines without what a layout adds: a statement written over three lines is the statement written on one. */
const withoutLayout = (lines: readonly string[]): string => lines.join('').replace(/[\s,;'"`]/g, '');

/** What is kept of a file to look for lines in it: each line that says something, where it is, how far it is indented, and whether it is text for a reader (inside a docstring) and no code. */
type Lines = ReadonlyArray<{ text: string; at: number; indent: number; forReaders: boolean }>;

function linesOf(path: string, content: string): Lines {
  const python = path.endsWith('.py');
  let inText = false;
  return content.split('\n').flatMap((line, i) => {
    const text = inOneSpace(line);
    const forReaders = inText;
    if (python && (text.split(/"""|'''/).length - 1) % 2 === 1) inText = !inText;
    return saysSomething(text) ? [{ text, at: i + 1, indent: line.length - line.trimStart().length, forReaders }] : [];
  });
}

/** One change a repair made, with the lines around it: what stood there before it and what stands there since. */
interface Change {
  file: RepairedFile;
  before: string[];
  since: string[];
  /** Which lines of `before` the repair wrote anew, and which of `since` it wrote in their place. */
  wrong: number[];
  right: number[];
}

interface DiffLine { sign: string; text: string }

/**
 * Whether a change says something of other places with the same code: it
 * wrote lines anew that were wrong, and that are wrong wherever they still
 * stand. Lines that were only added, or only taken out, say no more than
 * where; the same lines laid out otherwise, or written again elsewhere by the
 * same commit, were moved and not repaired; and what is logged is not what
 * the code does.
 */
function rewrites(part: readonly DiffLine[], addedByCommit: ReadonlySet<string>): boolean {
  const signed = (sign: string): string[] => part.filter((l) => l.sign === sign).map((l) => l.text);
  if (withoutLayout(signed('-')) === withoutLayout(signed('+'))) return false;
  const does = (line: string): boolean => tellsApart(line) && !LOGS.test(line);
  const [wrong, right] = [signed('-').filter(does), signed('+').filter(does)];
  if (wrong.length === 0 || right.length === 0 || wrong.every((line) => right.includes(line))) return false;
  return wrong.length === 1 || !wrong.every((line) => addedByCommit.has(line));
}

/** The changes of one hunk, each in the shapes it is looked for in. */
function changesIn(hunk: readonly DiffLine[], file: RepairedFile, addedByCommit: ReadonlySet<string>): Change[][] {
  const runs: Array<[first: number, last: number]> = [];
  for (const [i, line] of hunk.entries()) {
    if (line.sign === ' ') continue;
    const last = runs.at(-1);
    if (last && i - last[1] <= ONE_CHANGE) last[1] = i;
    else runs.push([i, i]);
  }
  /** How many unchanged lines follow one another from here, `most` at most. */
  const unchanged = (from: number, step: 1 | -1, most: number): number => {
    let n = 0;
    while (n < most && hunk[from + n * step]?.sign === ' ') n++;
    return n;
  };
  return runs.filter(([first, last]) => rewrites(hunk.slice(first, last + 1), addedByCommit)).map(([first, last]) => SHAPES.flatMap(([above, below]) => {
    const part = hunk.slice(first - unchanged(first - 1, -1, above), last + unchanged(last + 1, 1, below) + 1);
    const [before, since] = [part.filter((l) => l.sign !== '+'), part.filter((l) => l.sign !== '-')];
    if (before.filter((l) => tellsApart(l.text)).length < SAYS_AT_LEAST || since.filter((l) => tellsApart(l.text)).length < STANDS_AT_LEAST) return [];
    const changed = (lines: readonly DiffLine[]): number[] => lines.flatMap((l, i) => (l.sign === ' ' ? [] : [i]));
    return [{ file, before: before.map((l) => l.text), since: since.map((l) => l.text), wrong: changed(before), right: changed(since) }];
  })).filter((shapes) => shapes.length > 0);
}

/** The hunks of a diff of several commits, by commit, for the files asked about; lines that say nothing left out. */
function hunksOf(diff: string, asked: ReadonlyMap<string, RepairedFile>): Array<{ file: RepairedFile; lines: DiffLine[] }> {
  return diff.split('\x1e').slice(1).flatMap((block) => {
    const id = block.slice(0, block.indexOf('\n'));
    return block.split(/^diff --git /m).slice(1).flatMap((part) => {
      const path = /^\+\+\+ b\/(.*?)\t?$/m.exec(part)?.[1];
      const file = path === undefined ? undefined : asked.get(`${id}\n${path}`);
      if (!file) return [];
      return part.split(/^@@ .*$/m).slice(1).map((hunk) => ({
        file,
        lines: hunk.split('\n').slice(1).flatMap((l) => { const text = inOneSpace(l.slice(1)); return /^[ +-]/.test(l) && saysSomething(text) ? [{ sign: l[0]!, text }] : []; }),
      }));
    });
  });
}

/** Lines one after another in a file, by the place of the first among those kept of it. */
interface Place { file: string; from: number; count: number }

/** Where lines stand one after another in the files of a project. Only the lines asked for are looked up: a project has millions. */
class Written {
  private readonly files: ReadonlyMap<string, Lines>;
  private readonly at = new Map<string, Array<[file: string, index: number]>>();

  constructor(files: ReadonlyMap<string, string>, asked: ReadonlySet<string>) {
    this.files = new Map([...files].map(([path, content]) => [path, linesOf(path, content)]));
    for (const [file, lines] of this.files) {
      for (const [i, { text }] of lines.entries()) {
        if (!asked.has(text)) continue;
        const places = this.at.get(text);
        if (places) places.push([file, i]);
        else this.at.set(text, [[file, i]]);
      }
    }
  }

  placesOf(lines: readonly string[]): Place[] {
    // Begun from the line written in the fewest places
    let rarest: { offset: number; places: Array<[string, number]> } | undefined;
    for (const [offset, line] of lines.entries()) {
      const places = this.at.get(line);
      if (!places) return [];
      if (!rarest || places.length < rarest.places.length) rarest = { offset, places };
    }
    return (rarest?.places ?? []).flatMap(([file, index]) => {
      const from = index - rarest!.offset;
      return from >= 0 && lines.every((line, i) => this.files.get(file)![from + i]?.text === line) ? [{ file, from, count: lines.length }] : [];
    });
  }

  /** How many lines on both sides of two places are the same, one after another. */
  alikeAround(a: Place, b: Place): number {
    const [inA, inB] = [this.files.get(a.file)!, this.files.get(b.file)!];
    const run = (i: number, j: number, step: 1 | -1): number => {
      let n = 0;
      while (inA[i + n * step] && inA[i + n * step]!.text === inB[j + n * step]?.text) n++;
      return n;
    };
    return run(a.from - 1, b.from - 1, -1) + run(a.from + a.count, b.from + b.count, 1);
  }

  /** The lines a line of a place is under, by how far each is indented: the condition it is in, the function, the class. */
  private under({ file, from }: Place, line: number): string[] {
    const lines = this.files.get(file)!;
    const under: string[] = [];
    let { indent } = lines[from + line]!;
    for (let i = from + line - 1; i >= 0 && indent > 0; i--) {
      if (lines[i]!.indent >= indent) continue;
      under.push(lines[i]!.text);
      indent = lines[i]!.indent;
    }
    return under;
  }

  /** What a line of a place is written for: the databases its path or what it is under names, and the systems its path does. */
  writtenFor(place: Place, line: number): string {
    return `${namedIn(place.file, DATABASE_OR_SYSTEM)} ${namedIn(this.under(place, line).join('\n'), DATABASE)}`;
  }

  /** The share of the lines on both sides of a place that another has near it, in whatever order. */
  sharedAround(a: Place, b: Place): number {
    const near = ({ file, from, count }: Place, most: number): string[] => {
      const lines = this.files.get(file)!;
      return [...lines.slice(Math.max(0, from - most), from), ...lines.slice(from + count, from + count + most)].map((l) => l.text);
    };
    const others = new Set(near(b, 2 * AROUND));
    const its = near(a, AROUND);
    return its.length === 0 ? 1 : its.filter((line) => others.has(line)).length / its.length;
  }

  /** Whether some of these lines of a place are code, not text for a reader. */
  isCode = ({ file, from }: Place, lines: readonly number[]): boolean => lines.some((i) => !this.files.get(file)![from + i]!.forReaders);

  /** Where these lines of a place are, from the first to the last. */
  locationOf({ file, from }: Place, lines: readonly number[]): FactLocation {
    const its = this.files.get(file)!;
    return { file, line: its[from + lines[0]!]!.at, column: 1, endLine: its[from + lines.at(-1)!]!.at };
  }
}

const meet = (a: Place, b: Place): boolean => a.file === b.file && a.from < b.from + b.count && b.from < a.from + a.count;

/**
 * The change in the shape it is found elsewhere in, with where it stands and where the code from before it is left.
 *
 * @param open - The files the repairing commit changed: whoever made it had them open, and another of them that kept its lines was left so, or repaired in its own way.
 */
function missedBy(shapes: readonly Change[], written: Written, open: ReadonlySet<string>): Omit<MissedRepairFact, 'commit'> | undefined {
  for (const { file, before, since, wrong, right } of shapes) {
    const repaired = written.placesOf(since).find((place) => place.file === file.now);
    if (!repaired) continue; // what it repaired has changed again: what the repair says of today's code is not known
    const left = written.placesOf(before).filter((place) => !meet(place, repaired) && (place.file === repaired.file || !open.has(place.file)) && written.writtenFor(place, wrong[0]!) === written.writtenFor(repaired, right[0]!)
      && !isAdapted(repaired.file, right.map((i) => since[i]!), place.file, wrong.map((i) => before[i]!))
      && written.isCode(place, wrong) && before.length - wrong.length + written.alikeAround(place, repaired) >= ALIKE_AT_LEAST && written.sharedAround(repaired, place) >= SHARED_AT_LEAST);
    if (left.length === 0 || left.length > LEFT_AT_MOST) continue;
    return { repaired: written.locationOf(repaired, right), left: left.map((place) => written.locationOf(place, wrong)).sort((a, b) => inTextOrder(a.file, b.file) || a.line - b.line) };
  }
  return undefined;
}

/**
 * The versions of repaired files, before and after each repair, that this
 * clone does not hold. A clone can be made without the older versions of its
 * files (`git clone --filter=blob:none`): git then fetches each one when it
 * is asked for, and an analysis asks no remote for anything. What is there
 * is asked of the clone's own objects, which fetches nothing.
 */
export async function versionsLacking(root: string, repaired: readonly RepairedFile[]): Promise<string[]> {
  if (repaired.length === 0) return [];
  const partial = await git(root, ['config', '--name-only', '--get-regexp', '^(remote\\..*\\.promisor|extensions\\.partialclone)$']).catch(() => ''); // no such setting: git says so by failing
  if (partial.trim() === '') return [];
  const asked = new Set(repaired.map((r) => `${r.id}\n${r.path}`));
  const raw = await git(root, ['diff-tree', '--stdin', '-r', '--raw', '--no-abbrev', '--diff-filter=AM', '--no-renames', '--relative', '--format=%x1e%H'], `${[...new Set(repaired.map((r) => r.id))].join('\n')}\n`);
  const versions = new Set(raw.split('\x1e').slice(1).flatMap((block) => {
    const [id = '', ...changes] = block.split('\n');
    return changes.flatMap((line) => {
      const [, before = '', after = '', path = ''] = /^:(?:0+|100\d+) 100\d+ (\w+) (\w+) [AM]\t(.*)$/.exec(line) ?? [];
      return asked.has(`${id}\n${path}`) ? [before, after].filter((version) => !/^0*$/.test(version)) : [];
    });
  }));
  for (const held of (await git(root, ['cat-file', '--batch-all-objects', '--unordered', '--batch-check=%(objectname)'])).split('\n')) versions.delete(held);
  return [...versions].sort();
}

/** The hunks of some files of repairing commits, asked of git in one question. */
async function hunksAsked(root: string, some: readonly RepairedFile[]): Promise<ReturnType<typeof hunksOf>> {
  const diff = await git(root, [
    'diff-tree', '--stdin', '-r', '-p', `-U${CONTEXT}`, '--diff-filter=AM', '--no-renames', '--no-ext-diff', '--no-textconv', '--no-color', '--diff-algorithm=myers',
    '--src-prefix=a/', '--dst-prefix=b/', '--relative', '--format=%x1e%H', '--', ...new Set(some.map((r) => `:(literal)${r.path}`)),
  ], `${[...new Set(some.map((r) => r.id))].join('\n')}\n`);
  return hunksOf(diff, new Map(some.map((r) => [`${r.id}\n${r.path}`, r])));
}

/**
 * The repairs whose code from before them still stands elsewhere, newest
 * first, in the order the commits were read; undefined where the clone does
 * not hold the versions of the files they repaired, and it is not known.
 *
 * @param files - The project's files a copy could be in, by path: those it maintains ({@link isMaintained}).
 */
export async function missedRepairs(root: string, repaired: readonly RepairedFile[], files: ReadonlyMap<string, string>): Promise<MissedRepairFact[] | undefined> {
  const asked = repaired.filter((r) => files.has(r.now) && canMiss(r));
  if ((await versionsLacking(root, asked)).length > 0) return undefined;
  const questions = Array.from({ length: Math.ceil(asked.length / FILES_ASKED) }, (_, i) => asked.slice(i * FILES_ASKED, (i + 1) * FILES_ASKED));
  const hunks = (await batchProcess(questions, (some) => hunksAsked(root, some), { batchSize: ASKED_AT_ONCE })).flat();
  const added = new Map<number, Set<string>>();
  for (const { file, lines } of hunks) {
    const its = added.get(file.commit) ?? new Set<string>();
    added.set(file.commit, its);
    for (const { sign, text } of lines) if (sign === '+') its.add(text);
  }
  const changes = hunks.flatMap(({ file, lines }) => changesIn(lines, file, added.get(file.commit)!));
  if (changes.length === 0) return [];
  const written = new Written(files, new Set(changes.flat().flatMap((c) => [...c.before, ...c.since])));
  const open = new Map<number, Set<string>>();
  for (const { commit, now } of repaired) open.set(commit, (open.get(commit) ?? new Set()).add(now));
  const missed = changes.flatMap((shapes) => { const found = missedBy(shapes, written, open.get(shapes[0]!.file.commit)!); return found ? [{ commit: shapes[0]!.file.commit, ...found }] : []; });
  // The same change made in several places of a file is one repair
  return [...new Map(missed.map((m) => [JSON.stringify([m.commit, m.left]), m])).values()];
}
