/**
 * Where the lines a model was shown stand now. A commit that adds an import
 * moves every line under it and changes none: what was written still
 * describes the code, and what it says of `src/a.ts:12`, of `a.ts:12` or of
 * "line 12" is said of line 14 from then on.
 *
 * Every line a text names is placed again or the text is not kept: one that
 * may be either of two lines, or that was never shown, would point a person
 * at the wrong code, and asking again costs less than that.
 */

import type { FindingDebate, FindingReading, OpportunityExplanation } from '#core';

/** What goes on naming lines after one: `/392`, `, :74`, ` and :657`, `` `/`:423 ``, `-15`. */
const MORE = String.raw`(?:[\x60'"]?(?:\s*[,/&]\s*(?:(?:and|or)\s+)?|\s+(?:and|or|to|through)\s+|\s*[-–]\s*)[\x60'"]?:?\d+(?!\w|\.\d|:\d|%))*`;
/** `src/a.ts:12`, `a.ts:12-15`, `a.ts:12/40 and :57`: a word, a colon, and its lines. */
const PLACE = String.raw`(?<path>[^\s:,;"'\x60]+):(?<at>\d+(?!\w|:\d)${MORE})`;
/** `line 12`, `lines 12, 14 and 20-25`, with the file named right before it (`a.ts line 12`) or right after (`line 12 of a.ts`). */
const LINES = String.raw`(?:(?<before>[^\s:,;"'\x60]+)[\x60"']?,?\s+(?:(?:at|on|from)\s+)?)?\b[Ll]ines?\s+(?<numbers>\d+${MORE})(?=(?:\s+(?:of|in)\s+[\x60"']?(?<after>[^\s:,;"'\x60]+))?)`;
/** `:501`, where the file was named before. */
const SAME = String.raw`(?<![\w)\]}\x60'"./]):(?<same>\d+(?!\w|:\d)${MORE})`;
const NAMED = new RegExp(`${PLACE}|${LINES}|${SAME}`, 'g');
/** What a number that is no line counts: `12 files`, `407-line`. */
const COUNTS = String.raw`\s*-?\s*(?:lines?|files?|calls?|hours?|ms|seconds?|minutes?|[KM]?B|bytes?|times?|others?|more|functions?|findings?|packages?|of\s+(?:(?:the|its|these|those)\s+)?\d+)\b`;
const COUNTED = new RegExp(`^${COUNTS}`);
/** Numbers that stand alone, one or a list of them: no part of a word, a version, an amount or a share. */
const ALONE = new RegExp(String.raw`(?<![\w.#$€£:/^~–-])\d+(?!\w|\.\d|:\d|%)${MORE}`, 'g');
/** What is said before or after a number that makes it a line: `the loop at 448`, `the 448 line`. */
const AT = /\bat\s+$/;
const A_LINE = /^\s+line\b/;

/** What a match of {@link NAMED} holds. */
type Named = Partial<Record<'path' | 'at' | 'before' | 'numbers' | 'after' | 'same', string>>;

/** A text without the lines of the places it names: `src/a.ts:12-15` is `src/a.ts`, and "line 12" is "line". */
export const withoutPlaces = (text: string): string => text.replace(NAMED, (whole, ...rest) => {
  const { path, numbers, same } = rest.at(-1) as Named;
  return path ?? whole.replace((numbers ?? same)!, '');
});

/** The lines a model was shown, by file: the line each was, and the one it is. */
export class MovedLines {
  private readonly byFile: Map<string, Map<number, number>>;
  /** The lines that were named as places and stand elsewhere now, whatever their file. */
  private readonly left: Set<number>;

  /** @param already - Those found before, which this adds to (and leaves as they are). */
  constructor(already?: MovedLines) {
    this.byFile = new Map([...(already?.byFile ?? [])].map(([file, lines]) => [file, new Map(lines)]));
    this.left = new Set(already?.left);
  }

  /** A place of a file, which stands at `line` now and stood `by` lines higher (0 where it stands as it did), and the lines shown around it, as they are numbered now. */
  add(file: string, by: number, line: number, around: Iterable<number> = []): void {
    if (Number.isNaN(by)) return;
    if (by !== 0) this.left.add(line - by);
    let lines = this.byFile.get(file);
    if (!lines) this.byFile.set(file, (lines = new Map()));
    for (const n of [line, ...around]) lines.set(n - by, n);
  }

  /** Whether every line stands where it was shown. */
  get none(): boolean {
    return [...this.byFile.keys()].every((file) => !this.movedIn(file));
  }

  /**
   * A text with each line it names named where it is now; null when one of
   * them cannot be told.
   *
   * @param about - The file the text is about, which a line named alone is of.
   */
  in(text: string, about?: string): string | null {
    if (this.none) return text;
    let lost = this.namesAlone(text);
    /** Each of the numbers that go on naming lines of some files, where it is now; the last may count something instead (`a.ts:12 and 3 files`). */
    const placed = (numbers: string, files: readonly string[], then: string): string => numbers.replace(/:?\d+/g, (number, at: number) => {
      const n = number.replace(':', '');
      if (at > 0 && !number.startsWith(':') && at + number.length === numbers.length && COUNTED.test(then)) return number;
      const now = this.now(Number(n), files);
      lost ||= now === null;
      return number.replace(n, String(now ?? n));
    });
    const out = text.replace(NAMED, (whole, ...rest) => {
      const { path, at, before, numbers: lines, after, same } = rest.at(-1) as Named;
      const then = text.slice((rest.at(-3) as number) + whole.length);
      if (path !== undefined) {
        const files = this.filesNamed(path);
        // No file shown by that name: `audio:158` may still mean one of them, and `localhost:6379` none
        if (files.length === 0) lost ||= this.wasAPlace(at!);
        return files.length === 0 ? whole : `${path}:${placed(at!, files, then)}`;
      }
      const numbers = (lines ?? same)!;
      const named = [before, after].map((name) => (name ? this.filesNamed(name) : [])).find((files) => files.length > 0) ?? (about !== undefined && this.byFile.has(about) ? [about] : []);
      return `${whole.slice(0, -numbers.length)}${placed(numbers, named.length > 0 ? named : [...this.byFile.keys()], then)}`;
    });
    return lost ? null : out;
  }

  /** How many of some numbers were the line of a place that stands elsewhere now. */
  private placesAmong(numbers: string): number {
    return (numbers.match(/\d+/g) ?? []).filter((n) => this.left.has(Number(n))).length;
  }

  private wasAPlace(numbers: string): boolean {
    return this.placesAmong(numbers) > 0;
  }

  /** Whether a text names a place that moved by its number alone: in a list of such numbers, or as the one something is at. Any other number counts something. */
  private namesAlone(text: string): boolean {
    const rest = text.replace(NAMED, (whole) => ' '.repeat(whole.length));
    return [...rest.matchAll(ALONE)].some((m) => {
      const [numbers] = m;
      const then = rest.slice(m.index + numbers.length);
      return this.placesAmong(numbers) > 1 || (this.wasAPlace(numbers) && (A_LINE.test(then) || (AT.test(rest.slice(0, m.index)) && !COUNTED.test(then))));
    });
  }

  private movedIn(file: string): boolean {
    return [...this.byFile.get(file)!].some(([then, now]) => then !== now);
  }

  /** Where a line of one of some files is now: the one answer they give, or null when they give two or none that holds. */
  private now(n: number, files: readonly string[]): number | null {
    const answers = new Set(files.flatMap((file) => this.byFile.get(file)!.get(n) ?? []));
    if (answers.size === 1) return [...answers][0]!;
    return answers.size === 0 && files.every((file) => !this.movedIn(file)) ? n : null;
  }

  /** The files shown that a name can mean: its whole path, or the end of it (`redis.ts`, `server/redis.ts`), whatever bracket stands before it. */
  private filesNamed(name: string): string[] {
    const files = [...this.byFile.keys()];
    const meant = (as: string): string[] => files.filter((file) => file === as || file.endsWith(`/${as}`));
    const asWritten = meant(name);
    return asWritten.length > 0 ? asWritten : meant(name.replace(/^[([{<*_]+/, '').replace(/[)\]}>*_.]+$/, ''));
  }
}

/** Each of some texts with its lines where they are now, or null when one cannot be told. */
function all(texts: readonly string[], moved: MovedLines, about?: string): string[] | null {
  const out = texts.map((t) => moved.in(t, about));
  return out.every((t) => t !== null) ? out : null;
}

/** The file of a place: `src/a.ts` of `src/a.ts:12`. */
const fileOf = (place: string): string => place.replace(/:\d+$/, '');

/**
 * An explanation that names its lines where they are now, or null when one
 * cannot be told. What a debate said is moved with the debate
 * ({@link debateMoved}), whose evidence has places of its own.
 */
export function explanationMoved(e: OpportunityExplanation, moved: MovedLines, places: string[]): OpportunityExplanation | null {
  if (moved.none) return e;
  const said = all([e.summary, e.priority, e.effort], moved);
  const steps = all(e.steps, moved);
  const caveats = all(e.caveats, moved);
  const findings = e.findings.map((f) => {
    const location = moved.in(f.location);
    const reason = f.debate ? f.reason : moved.in(f.reason, fileOf(f.location));
    return location === null || reason === null ? null : { ...f, location, reason };
  });
  if (!said || !steps || !caveats || !findings.every((f) => f !== null)) return null;
  return { ...e, places, summary: said[0]!, priority: said[1]!, effort: said[2]!, steps, caveats, findings };
}

type Side = { reason: string; cites: Array<{ at: string; quote: string }> };

/**
 * A debated reading that names its lines where they are now, in what was said
 * for it and against it, its evidence under the labels it has now; null when
 * one of them cannot be told.
 */
export function debateMoved(reading: FindingReading, debate: FindingDebate, moved: MovedLines, labels: readonly string[][]): FindingReading | null {
  if (moved.none) return { ...reading, debate };
  const about = fileOf(reading.location);
  const side = <S extends Side>(s: S | undefined): S | null | undefined => {
    if (!s) return undefined;
    const reason = moved.in(s.reason, about);
    const at = all(s.cites.map((c) => c.at), moved);
    return reason === null || !at ? null : { ...s, reason, cites: s.cites.map((c, i) => ({ ...c, at: at[i]! })) };
  };
  const rounds = [];
  for (const [i, r] of debate.rounds.entries()) {
    const { challenge: said, defense: answered, ...rest } = r;
    const [challenge, defense] = [side(said), side(answered)];
    if (challenge === null || defense === null) return null;
    rounds.push({ ...rest, evidence: labels[i] ?? r.evidence, ...(challenge ? { challenge } : {}), ...(defense ? { defense } : {}) });
  }
  const [now, first] = [moved.in(reading.reason, about), moved.in(debate.first.reason, about)];
  return now === null || first === null ? null : { ...reading, reason: now, debate: { ...debate, first: { ...debate.first, reason: first }, rounds } };
}
