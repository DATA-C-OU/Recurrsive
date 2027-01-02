/**
 * The code a result points at: how a place in it is named, the lines shown
 * for it, those kept with an analysis, and where they are on the host that
 * serves the repository. One meaning of each for every surface: the
 * dashboard, the command line, the MCP tools, the reports and the model.
 *
 * Nothing here reads a file: the lines are given, already redacted
 * (`readCheckoutLines` in the engine is the one reader).
 */

import { z } from 'zod';
import type { PlaceBeside, SourceLocation, WayStep } from './types/opportunities.js';
import { largest } from './utils/lists.js';
import { azureWeb, cloneAddress } from './utils/repository.js';
import { counted, plural } from './words.js';
import { redactSecrets } from './utils/secrets.js';

/** Lines of a file, from one to another. */
export interface Lines {
  from: number;
  to: number;
}

/** A place in the code: a file, and the lines when the place has any. */
export interface CodePlace {
  file: string;
  start_line?: number | null | undefined;
  end_line?: number | null | undefined;
  /** The lines it points at between the two, when they are not all of them. */
  marks?: readonly Lines[] | undefined;
}

/** The lines a place points at; none when it names no line. */
function linesOf({ start_line: from, end_line: to, marks }: CodePlace): readonly Lines[] {
  return marks ?? (from == null ? [] : [{ from, to: Math.max(from, to ?? from) }]);
}

/** Whether a place points at a line, among the lines shown around it. */
export const pointsAt = (place: CodePlace, line: number): boolean => linesOf(place).some(({ from, to }) => line >= from && line <= to);

/** Stretches of lines named one by one, at most; more are named by the first and the last line. */
const STRETCHES_NAMED = 4;

/** A place as a person reads it: `src/a.ts`, `src/a.ts:12`, `src/a.ts:12–14`, `src/a.ts:12, 15–17`. */
export function placeName(place: CodePlace): string {
  const lines = linesOf(place);
  const [first, last] = [lines[0], lines.at(-1)];
  if (!first || !last) return place.file;
  const named = lines.length <= STRETCHES_NAMED ? lines : [{ from: first.from, to: last.to }];
  return `${place.file}:${named.map(({ from, to }) => (to > from ? `${from}–${to}` : `${from}`)).join(', ')}`;
}

/** Characters of code quoted in a statement, at most. */
const MOST_QUOTED = 80;

/**
 * Code quoted in a sentence, as Markdown quotes it and every surface reads
 * it: on one line, credentials redacted, cut when long, between more
 * backticks than it holds.
 */
export function inCode(code: string, most = MOST_QUOTED): string {
  const line = redactSecrets(code.replace(/\s+/g, ' ').trim());
  const text = line.length > most ? `${line.slice(0, most - 1)}…` : line;
  const ticks = '`'.repeat(largest(text.match(/`+/g)?.map((run) => run.length) ?? [], 0) + 1);
  const pad = text.startsWith('`') || text.endsWith('`') ? ' ' : '';
  return `${ticks}${pad}${text}${pad}${ticks}`;
}

// ── The lines shown for a place ───────────────────────────────────────────

/** Lines shown either side of what a place points at. */
const CONTEXT = 3;

/** Lines shown for one place, at most, when the reader is a model. */
export const MAX_EXCERPT_LINES = 60;

/** Of those, how many come from the end of a construct too long to show whole. */
const TAIL_LINES = 12;

/** Characters shown of one line; a longer one ends with `…`. */
const MAX_LINE_CHARS = 200;

/** Numbered lines of a file, some of them, with where a long stretch was left out. */
export const CodeExcerptSchema = z.object({
  lines: z.array(z.object({ n: z.number().int().positive(), text: z.string() })),
  /** Lines left out of a construct too long to show whole. */
  gap: z.object({ from: z.number().int().positive(), to: z.number().int().positive() }).optional(),
});

/** Inferred TypeScript type for {@link CodeExcerptSchema}. */
export type CodeExcerpt = z.infer<typeof CodeExcerptSchema>;

/** How much is shown of a place: lines either side of it, and lines in all. */
export interface ExcerptSize {
  context?: number;
  max?: number;
}

/** Characters that show nothing and change what is shown: a terminal's control codes, and those that reorder the text around them (code that reads as other code than runs). */
const UNSEEN = /(?!\t)[\p{Cc}\u200e\u200f\u202a-\u202e\u2066-\u2069]/gu;

/** A line as it is shown: every character of it seen, cut when long. */
function shown(line: string): string {
  const text = line.replace(UNSEEN, (c) => `<U+${c.charCodeAt(0).toString(16).toUpperCase().padStart(4, '0')}>`);
  return text.length > MAX_LINE_CHARS ? `${text.slice(0, MAX_LINE_CHARS - 1)}…` : text;
}

/**
 * The lines shown for `line` to `endLine` (or `line` alone) of a file of
 * `total` lines: one stretch with the lines either side, or its beginning and
 * its end when it is longer than `max`. None when `line` is not in the file.
 */
function stretchesOf(total: number, line: number, endLine: number | null | undefined, size: ExcerptSize): Array<readonly [from: number, to: number]> {
  if (!Number.isInteger(line) || line < 1 || line > total) return [];
  const context = size.context ?? CONTEXT;
  const max = size.max ?? MAX_EXCERPT_LINES;
  const last = endLine != null && Number.isInteger(endLine) && endLine > line ? Math.min(endLine, total) : line;
  const from = Math.max(1, line - context);
  const to = Math.min(total, last + context);
  if (to - from + 1 <= max) return [[from, to]];
  const tail = Math.min(TAIL_LINES, Math.floor(max / 4));
  return [[from, from + (max - tail - 1) - 1], [to - tail + 1, to]];
}

/** Whether a place is the whole of a file too long to show: it is about the file, and its first lines (the imports) say nothing of it. */
function isWholeFile(total: number, line: number, endLine: number | null | undefined, size: ExcerptSize): boolean {
  return line === 1 && endLine != null && endLine >= total && total > (size.max ?? MAX_EXCERPT_LINES);
}

/** The excerpt some stretches make: their lines, and what lies between them. */
function excerptFrom(stretches: ReadonlyArray<readonly [number, number]>, textOf: (n: number) => string | undefined): CodeExcerpt | null {
  const lines: CodeExcerpt['lines'] = [];
  for (const [from, to] of stretches) {
    for (let n = from; n <= to; n++) {
      const text = textOf(n);
      if (text === undefined) return null;
      lines.push({ n, text });
    }
  }
  const [head, tail] = stretches;
  if (!head) return null;
  return { lines, ...(tail ? { gap: { from: head[1] + 1, to: tail[0] - 1 } } : {}) };
}

/**
 * From `line` to `endLine` (or `line` alone) with a few lines either side,
 * cut to its beginning and its end when longer than `max` lines. Null when
 * `line` is not a line of the file.
 */
export function excerptOf(lines: readonly string[], line: number, endLine?: number | null, size: ExcerptSize = {}): CodeExcerpt | null {
  return excerptFrom(stretchesOf(lines.length, line, endLine, size), (n) => shown(lines[n - 1] ?? ''));
}

/** One line as every excerpt and lookup shows it in text, so a citation can name it. */
export function numberedLine(n: number, text: string): string {
  return `${String(n).padStart(5)} | ${shown(text)}`;
}

/** An excerpt as text: numbered lines, and one line saying which were left out. */
export function renderExcerpt(e: CodeExcerpt): string {
  const out: string[] = [];
  for (const l of e.lines) {
    if (e.gap && l.n === e.gap.to + 1) out.push(`      | … lines ${e.gap.from}–${e.gap.to} not shown …`);
    out.push(numberedLine(l.n, l.text));
  }
  return out.join('\n');
}

/**
 * An excerpt's text ({@link renderExcerpt}) without the numbers of its lines:
 * what the code says, which an edit higher up in the file does not change.
 */
export function withoutLineNumbers(excerpt: string): string {
  return excerpt
    .replace(/^ *\d+ \| /gm, '| ')
    .replace(/^ *\| … lines (\d+)–(\d+) not shown …$/gm, (_, from: string, to: string) => `| … not shown: ${Number(to) - Number(from) + 1} …`);
}

// ── The lines kept with an analysis ───────────────────────────────────────

/** Lines kept for one place, at most: enough to see what it says; the file is one step away. */
const KEPT_SIZE = { max: 30 } as const satisfies ExcerptSize;

/** Characters of code kept with one analysis, at most: about two thousand places. */
const MAX_KEPT_CHARS = 2_000_000;

/** Places looked at for one analysis, at most. */
const MAX_KEPT_PLACES = 4_000;

/**
 * The lines of the project's files its results point at, as they were in the
 * analyzed commit, credentials redacted: once for every result that shows
 * them, file by file. Kept with the analysis, so whoever reads a result sees
 * the code it is about without a checkout.
 */
export const KeptCodeSchema = z.object({
  /** Each file's number of lines, and the stretches kept of it, in order. */
  files: z.record(z.string(), z.object({
    lines: z.number().int().nonnegative(),
    kept: z.array(z.object({ from: z.number().int().positive(), text: z.array(z.string()) })),
  })),
  /** Files a result names that the project does not have (the security policy a rule says is missing): there is no code to show, and no address to open. */
  absent: z.array(z.string()).optional(),
  /** Who said that no code is kept with this project's results; left out when nobody did. */
  off: z.enum(['repository', 'workspace']).optional(),
});

/** Inferred TypeScript type for {@link KeptCodeSchema}. */
export type KeptCode = z.infer<typeof KeptCodeSchema>;

/**
 * The code to keep for `places`, the most important first: each one's lines
 * while there is room, lines that two places share once. `linesOf` gives a
 * file's lines, null for one that cannot be read; files are asked for a few
 * at a time and none is held.
 */
export async function keepCode(places: Iterable<CodePlace>, linesOf: (file: string) => Promise<readonly string[] | null>, room = MAX_KEPT_CHARS): Promise<KeptCode> {
  const wanted = new Map<string, Array<{ rank: number; line: number; end: number | null | undefined }>>();
  let rank = 0;
  for (const p of places) {
    if (rank >= MAX_KEPT_PLACES) break;
    if (p.start_line == null) continue;
    let of = wanted.get(p.file);
    if (!of) wanted.set(p.file, (of = []));
    of.push({ rank: rank++, line: p.start_line, end: p.end_line });
  }

  const totals = new Map<string, number>();
  const read: Array<{ rank: number; file: string; excerpt: CodeExcerpt }> = [];
  const files = [...wanted.keys()].reverse();
  const next = async (): Promise<void> => {
    for (let file = files.pop(); file !== undefined; file = files.pop()) {
      const lines = await linesOf(file);
      if (!lines) continue;
      totals.set(file, lines.length);
      for (const { rank: r, line, end } of wanted.get(file) ?? []) {
        if (isWholeFile(lines.length, line, end, KEPT_SIZE)) continue;
        const excerpt = excerptOf(lines, line, end, KEPT_SIZE);
        if (excerpt) read.push({ rank: r, file, excerpt });
      }
    }
  };
  await Promise.all(Array.from({ length: 16 }, next));

  const kept = new Map<string, Map<number, string>>();
  let left = room;
  for (const { file, excerpt } of read.sort((a, b) => a.rank - b.rank)) {
    const has = kept.get(file) ?? new Map<number, string>();
    const more = excerpt.lines.filter((l) => !has.has(l.n));
    const size = more.reduce((sum, l) => sum + l.text.length + 1, 0);
    if (size > left) continue; // a shorter place further on may still have room
    left -= size;
    for (const l of more) has.set(l.n, l.text);
    kept.set(file, has);
  }
  return { files: Object.fromEntries([...totals].map(([file, lines]) => [file, { lines, kept: inStretches(kept.get(file) ?? new Map()) }])) };
}

/** Lines by number as the stretches they make. */
function inStretches(lines: ReadonlyMap<number, string>): Array<{ from: number; text: string[] }> {
  const out: Array<{ from: number; text: string[] }> = [];
  for (const [n, text] of [...lines].sort(([a], [b]) => a - b)) {
    const last = out.at(-1);
    if (last && last.from + last.text.length === n) last.text.push(text);
    else out.push({ from: n, text: [text] });
  }
  return out;
}

/** The code kept for a place, or null when none is. */
export function codeAt(kept: KeptCode | null | undefined, place: CodePlace): CodeExcerpt | null {
  const file = kept && Object.hasOwn(kept.files, place.file) ? kept.files[place.file] : undefined;
  if (!file || place.start_line == null || isWholeFile(file.lines, place.start_line, place.end_line, KEPT_SIZE)) return null;
  return excerptFrom(stretchesOf(file.lines, place.start_line, place.end_line, KEPT_SIZE), (n) => {
    const stretch = file.kept.find((s) => n >= s.from && n < s.from + s.text.length);
    return stretch?.text[n - stretch.from];
  });
}

/** What happens on a line of the way to a place. */
export const stepAt = (says: string, { file, line }: { file: string; line: number }): WayStep => ({ says, file, start_line: line });

/** What is shown with some places, as places whose code is to be kept too: the lines the ways to them lead over, and those they are read beside. */
export const placesShownWith = (places: readonly SourceLocation[]): CodePlace[] => places.flatMap((p) => [...(p.way ?? []), ...(p.beside ? [p.beside] : [])]);

/** A way in one line: what happens at each step, and where. */
export const wayShown = (way: readonly WayStep[]): string => way.map((step) => `${step.says} (${step.file}:${step.start_line})`).join(' → ');

/** Whether two places are reached the same way: by the same steps, or neither by any. */
const sameWay = (a: readonly WayStep[] | undefined, b: readonly WayStep[] | undefined): boolean =>
  (a?.length ?? 0) === (b?.length ?? 0) && (a ?? []).every((step, i) => step.says === b![i]!.says && step.file === b![i]!.file && step.start_line === b![i]!.start_line);

/** Whether two places are read beside the same one, or neither beside any. */
const sameBeside = (a: PlaceBeside | undefined, b: PlaceBeside | undefined): boolean =>
  a?.says === b?.says && a?.file === b?.file && a?.start_line === b?.start_line && a?.end_line === b?.end_line;

/** One line as it was kept, without what it is indented by. */
function lineAt(kept: KeptCode | null | undefined, { file, start_line: n }: WayStep): string | undefined {
  const stretches = kept && Object.hasOwn(kept.files, file) ? kept.files[file]?.kept : undefined;
  const at = stretches?.find((s) => n >= s.from && n < s.from + s.text.length);
  return at?.text[n - at.from]?.trim();
}

/** What a place is about when it is not lines of a file: the whole of one, one the project does not have, or the project itself. */
export type PlaceAbout = { kind: 'file'; lines: number } | { kind: 'missing' } | { kind: 'project' };

/** A place with the code kept for it, its address on the repository's host and what it is about, each when there is one. */
export type PlaceWithCode = Omit<SourceLocation, 'way' | 'beside'> & {
  /** How it is reached, each step with the line it is on and its address on the host, each when there is one. */
  way?: Array<WayStep & { text?: string; url?: string }>;
  /** The place to read beside it, with the code there and its address on the host, each when there is one. */
  beside?: PlaceBeside & { code?: CodeExcerpt; url?: string };
  code?: CodeExcerpt;
  url?: string;
  about?: PlaceAbout;
  /** The lines pointed at, when they are not one stretch: places of a result that stand together are shown as one. */
  marks?: Lines[];
  /** How many places of the result this one shows, when more than one. */
  places?: number;
};

/** A place as a person reads it, with what is to be said of it beside its name: what it is about, and how severe it is when it says so. */
export function placeShown(place: Pick<PlaceWithCode, 'about' | 'severity'> & CodePlace): { name: string; note?: string } {
  const { name, note: about } = namedPlace(place);
  const note = [about, place.severity].filter(Boolean).join(', ');
  return { name, ...(note ? { note } : {}) };
}

function namedPlace(place: Pick<PlaceWithCode, 'about'> & CodePlace): { name: string; note?: string } {
  switch (place.about?.kind) {
    case 'file':
      return { name: place.file, note: plural(place.about.lines, 'line') };
    case 'missing':
      return { name: place.file, note: 'missing' };
    case 'project':
      return { name: 'the whole project' };
    default:
      return { name: placeName(place) };
  }
}

/** How many places of a result these show: neighbors shown as one are counted each. */
export const placeCount = (places: readonly PlaceWithCode[]): number => places.reduce((n, p) => n + (p.places ?? 1), 0);

/** Where the code of an analysis' results is: the lines kept with it, and the repository and commit it was read from. */
export interface CodeSource {
  kept: KeptCode | null | undefined;
  /** The repository's address, as the project is analyzed by it. */
  repository?: string | null | undefined;
  commit?: string | null | undefined;
}

/** Places of one result that are shown with their code, at most; those past them with their address alone. */
const MOST_WITH_CODE = 100;

/**
 * The places of a result that follow each other closely enough in a file for
 * the code around one to be the code around the next, together: shown one by
 * one they are the same lines over and over. The first keeps its line, so what
 * is said of a place by its line still finds it.
 */
function together(places: readonly SourceLocation[], kept: KeptCode | null | undefined): Array<{ place: PlaceWithCode; of: readonly SourceLocation[] }> {
  const out: Array<{ place: PlaceWithCode; of: SourceLocation[] }> = [];
  for (const next of places) {
    const last = out.at(-1);
    const stretch = linesOf(next)[0];
    const before = last ? linesOf(last.place) : [];
    const [first, end] = [before[0], before.at(-1)];
    const near = last && stretch && first && end && last.place.file === next.file && stretch.from >= first.from
      && stretch.from <= end.to + 2 * CONTEXT + 1 && Math.max(end.to, stretch.to) - first.from + 1 + 2 * CONTEXT <= KEPT_SIZE.max
      && !aboutOf(next, kept) && !aboutOf(last.place, kept)
      // What is said of one is said of all of them: how they are reached, what they are read beside, and how severe they are
      && sameWay(next.way, last.place.way) && sameBeside(next.beside, last.place.beside) && next.severity === last.place.severity;
    if (!near) {
      out.push({ place: next, of: [next] });
      continue;
    }
    last.of.push(next);
    // Lines that touch are one stretch
    const marks = stretch.from <= end.to + 1 ? [...before.slice(0, -1), { from: end.from, to: Math.max(end.to, stretch.to) }] : [...before, stretch];
    const { end_column: _of, marks: _before, ...rest } = last.place;
    last.place = { ...rest, end_line: marks.at(-1)!.to, ...(marks.length > 1 ? { marks } : {}), places: last.of.length };
  }
  return out;
}

/** Places named, neighbors together: the first `most` names, and how many places are left. */
export function placeNames(places: readonly CodePlace[], most: number): { names: string[]; more: number } {
  const all = together(places.map(({ file, start_line, end_line }) => ({ file, ...(start_line == null ? {} : { start_line }), ...(end_line == null ? {} : { end_line }) })), null).map(({ place }) => place);
  return { names: all.slice(0, most).map(placeName), more: placeCount(all.slice(most)) };
}

/** A result's places as every surface shows them: neighbors together, each with its address, the first of them with their code. */
export function placesWithCode(places: readonly SourceLocation[], source: CodeSource, most = MOST_WITH_CODE): PlaceWithCode[] {
  // Where only some of a group's lines were kept (the room ran out), each is shown with what it has
  const shown = together(places, source.kept).flatMap(({ place, of }) => (of.length > 1 && !codeAt(source.kept, place) && of.some((p) => codeAt(source.kept, p)) ? of : [place]));
  return addressed(shown, source, most);
}

function addressed(places: readonly PlaceWithCode[], { kept, repository, commit }: CodeSource, most: number): PlaceWithCode[] {
  const host = repository ? hostedRepository(repository) : null;
  const besideWithCode = ({ says, file, start_line, end_line }: PlaceBeside): PlaceWithCode['beside'] => {
    const at = { file, start_line, ...(end_line === undefined ? {} : { end_line }) };
    const code = codeAt(kept, at);
    return { says, ...at, ...(code ? { code } : {}), ...(host && commit ? { url: sourceUrl(host, commit, at) } : {}) };
  };
  return places.map((place, i) => {
    const code = i < most ? codeAt(kept, place) : null;
    const about = aboutOf(place, kept);
    const url = host && commit && about?.kind !== 'missing' && about?.kind !== 'project' ? sourceUrl(host, commit, place) : undefined;
    const way = place.way?.map((step, at, steps) => {
      // Two steps on one line (`app.get('/cats', () => find())`): the line is shown with the first
      const again = steps[at - 1]?.file === step.file && steps[at - 1]?.start_line === step.start_line;
      const text = i < most && !again ? lineAt(kept, step) : undefined;
      return { says: step.says, file: step.file, start_line: step.start_line, ...(text !== undefined ? { text } : {}), ...(host && commit ? { url: sourceUrl(host, commit, step) } : {}) };
    });
    const beside = place.beside && besideWithCode(place.beside);
    return { ...place, ...(way ? { way } : {}), ...(beside ? { beside } : {}), ...(code ? { code } : {}), ...(url ? { url } : {}), ...(about ? { about } : {}) };
  });
}

function aboutOf(place: CodePlace, kept: KeptCode | null | undefined): PlaceAbout | undefined {
  if (place.file === '.') return { kind: 'project' };
  if (kept?.absent?.includes(place.file)) return { kind: 'missing' };
  const file = kept && Object.hasOwn(kept.files, place.file) ? kept.files[place.file] : undefined;
  return file && place.start_line != null && isWholeFile(file.lines, place.start_line, place.end_line, KEPT_SIZE) ? { kind: 'file', lines: file.lines } : undefined;
}

/** A place in one line of text, with what is to be said of it: `src/a.ts:12`, `src/a.ts (812 lines)`, `SECURITY.md (missing)`. */
export function placeLine(place: CodePlace, kept: KeptCode | null | undefined): string {
  const about = aboutOf(place, kept);
  const { name, note } = placeShown({ ...place, ...(about ? { about } : {}) });
  return note ? `${name} (${note})` : name;
}

/** Why some of the places shown with their code have none, in one sentence for a person; null when each that names a line has it. */
export function whyNoCode(places: readonly PlaceWithCode[], kept: KeptCode | null | undefined, most = MOST_WITH_CODE): string | null {
  const named = places.slice(0, most).filter((p) => p.start_line != null && p.about === undefined);
  const without = named.filter((p) => !p.code).length;
  if (without === 0) return null;
  if (!kept) return 'This analysis was made before code was kept with it. Analyze again to see it here.';
  if (kept.off === 'repository') return 'No code is kept: the repository’s configuration says so (`output.code`).';
  if (kept.off === 'workspace') return 'No code is kept on this server: its settings say so.';
  const why = 'the files could not be read as text, or the analysis had more places than it keeps code for.';
  return without === named.length ? `The code here was not kept: ${why}` : `The code of ${counted(without)} of ${counted(named.length)} places was not kept: ${why}`;
}

// ── Where the code is on its host ─────────────────────────────────────────

/** A repository's page on a host whose addresses are known. */
export interface HostedRepository {
  kind: keyof typeof HOSTS;
  /** Its page, without a slash at the end: `https://github.com/owner/name`. */
  web: string;
}

/** What a repository is called on most hosts. */
const OWNER_NAME = /^[^/]+\/[^/]+$/;

/** How a kind of host addresses a commit, and lines of a file in it. */
interface HostAddresses {
  /** Its host names: the maker's own, and an install of one's own that is named after it. */
  named: RegExp;
  /** What follows the host in a repository's address, where it is not `owner/name`. */
  path?: RegExp;
  commit: (web: string, commit: string) => string;
  place: (web: string, commit: string, file: string, lines: Lines | null) => string;
}

/** One that has a commit's files under its own address, and the lines after a sign. */
const filesUnder = (commit: string, files: string, lines: (from: number, to: number) => string): Pick<HostAddresses, 'commit' | 'place'> => ({
  commit: (web, at) => `${web}/${commit}/${at}`,
  place: (web, at, file, its) => `${web}/${files}/${at}/${inAddress(file)}${its ? lines(its.from, its.to) : ''}`,
});

const HOSTS = {
  github: { named: /^(?:github\.com$|github\.)/, ...filesUnder('commit', 'blob', (a, b) => (a === b ? `#L${a}` : `#L${a}-L${b}`)) },
  gitlab: { named: /^(?:gitlab\.com$|gitlab\.)/, path: /^[^/]+(?:\/[^/]+)+$/, ...filesUnder('-/commit', '-/blob', (a, b) => (a === b ? `#L${a}` : `#L${a}-${b}`)) },
  bitbucket: { named: /^bitbucket\.org$/, ...filesUnder('commits', 'src', (a, b) => (a === b ? `#lines-${a}` : `#lines-${a}:${b}`)) },
  azure: {
    named: /^dev\.azure\.com$/,
    path: /^[^/]+\/[^/]+\/_git\/[^/]+$/,
    commit: (web, at) => `${web}/commit/${at}`,
    // The end is the line after the last, before its first character
    place: (web, at, file, its) => `${web}?path=/${inAddress(file)}&version=GC${at}${its ? `&line=${its.from}&lineEnd=${its.to + 1}&lineStartColumn=1&lineEndColumn=1` : ''}`,
  },
  gitea: { named: /^(?:codeberg\.org$|gitea\.|forgejo\.)/, ...filesUnder('commit', 'src/commit', (a, b) => (a === b ? `#L${a}` : `#L${a}-L${b}`)) },
} as const satisfies Record<string, HostAddresses>;

const KINDS = ['github', 'gitlab', 'bitbucket', 'azure', 'gitea'] as const satisfies ReadonlyArray<keyof typeof HOSTS>;

/**
 * The page of the repository an address names (`https://host/owner/name.git`,
 * `git@host:owner/name.git`), when its host is one whose addresses are known:
 * GitHub, GitLab, Bitbucket, Azure DevOps, Codeberg, or an own install named after its
 * software (`gitlab.example.com`). Null for anything else, a directory and an
 * address that carries credentials among them.
 */
export function hostedRepository(address: string): HostedRepository | null {
  if (address.length > 2_000) return null;
  const m = /^(?:(https?):\/\/|ssh:\/\/git@|git@)([a-z0-9.-]+(?::\d+)?)[/:]((?:[\w.~/-]|%[0-9a-f]{2})+)$/i.exec(azureWeb(address) ?? cloneAddress(address));
  if (!m) return null;
  const [, scheme, host = '', path = ''] = m;
  const kind = KINDS.find((k) => HOSTS[k].named.test(host.toLowerCase()));
  const parts = path.replace(/\/$/, '').replace(/\.git$/, '').split('/');
  if (!kind || parts.some((p) => p === '' || p === '.' || p === '..')) return null;
  const { path: shape = OWNER_NAME }: HostAddresses = HOSTS[kind];
  if (!shape.test(parts.join('/'))) return null;
  // An address to clone over ssh names a port of ssh's, never of the web page's
  return { kind, web: `${scheme?.toLowerCase() ?? 'https'}://${(scheme ? host : host.replace(/:\d+$/, '')).toLowerCase()}/${parts.join('/')}` };
}

/** `owner/name` of a repository on github.com, as GitHub's own tools take it; null for one kept elsewhere. */
export function gitHubSlug(address: string): string | null {
  const hosted = hostedRepository(address);
  return hosted?.kind === 'github' && /^https?:\/\/github\.com\//.test(hosted.web) ? hosted.web.replace(/^https?:\/\/github\.com\//, '') : null;
}

/** A path as an address holds it; parentheses too, which would end a link written in Markdown. */
const inAddress = (path: string): string => path.split('/').map((s) => encodeURIComponent(s).replace(/[()]/g, (c) => (c === '(' ? '%28' : '%29'))).join('/');

/** Where a place is on the repository's host, in the commit analyzed: its lines, or its file when it names none. */
export function sourceUrl(repository: HostedRepository, commit: string, { file, start_line, end_line }: CodePlace): string {
  const lines = start_line == null ? null : { from: start_line, to: end_line != null && end_line > start_line ? end_line : start_line };
  return HOSTS[repository.kind].place(repository.web, encodeURIComponent(commit), file, lines);
}

/** Where a commit is on the repository's host. */
export function commitUrl(repository: HostedRepository, commit: string): string {
  return HOSTS[repository.kind].commit(repository.web, encodeURIComponent(commit));
}
