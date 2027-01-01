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

/** `src/a.ts:12`, `a.ts:12-15`: a word, a colon, a line or two. */
const PLACE = String.raw`(?<path>[^\s:,;"'\x60]+):(?<line>\d+)(?:(?<dash>[-–])(?<last>\d+))?(?![\w:])`;
/** `line 12`, `lines 12, 14 and 20-25`, with the file named right before it (`a.ts line 12`) or right after (`line 12 of a.ts`). */
const LINES = String.raw`(?:(?<before>[^\s:,;"'\x60]+)[\x60"']?,?\s+(?:(?:at|on|from)\s+)?)?\b(?<word>[Ll]ines?)\s+(?<numbers>\d+(?:\s*(?:,|-|–|to|and|through|or|,\s*and)\s*\d+)*)(?=(?:\s+(?:of|in)\s+[\x60"']?(?<after>[^\s:,;"'\x60]+))?)`;
const NAMED = new RegExp(`${PLACE}|${LINES}`, 'g');

/** A text without the lines of the places it names: `src/a.ts:12-15` is `src/a.ts`, and "line 12" is "line". */
export const withoutPlaces = (text: string): string => text
  .replace(NAMED, (whole, ...rest) => {
    const { path, numbers } = rest.at(-1) as Record<string, string | undefined>;
    return path ?? whole.replace(numbers!, '');
  });

/** The lines a model was shown, by file: the line each was, and the one it is. */
export class MovedLines {
  private readonly byFile: Map<string, Map<number, number>>;

  /** @param already - Those found before, which this adds to (and leaves as they are). */
  constructor(already?: MovedLines) {
    this.byFile = new Map([...(already?.byFile ?? [])].map(([file, lines]) => [file, new Map(lines)]));
  }

  /** Lines of a file, as they are numbered now, that all stood `by` lines higher; `by` is 0 for those that stand where they did. */
  add(file: string, by: number, now: Iterable<number>): void {
    if (Number.isNaN(by)) return;
    let lines = this.byFile.get(file);
    if (!lines) this.byFile.set(file, (lines = new Map()));
    for (const n of now) lines.set(n - by, n);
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
    let lost = false;
    const placed = (n: string, files: readonly string[]): string => {
      const now = this.now(Number(n), files);
      lost ||= now === null;
      return String(now ?? n);
    };
    const out = text.replace(NAMED, (whole, ...rest) => {
      const { path, line, dash, last, before, numbers, after } = rest.at(-1) as Record<string, string | undefined>;
      if (path !== undefined) {
        const files = this.filesNamed(path);
        return files.length === 0 ? whole : `${path}:${placed(line!, files)}${last ? `${dash}${placed(last, files)}` : ''}`;
      }
      const files = [before, after].map((name) => (name ? this.filesNamed(name) : [])).find((named) => named.length > 0) ?? (about !== undefined && this.byFile.has(about) ? [about] : []);
      const at = whole.lastIndexOf(numbers!);
      return `${whole.slice(0, at)}${numbers!.replace(/\d+/g, (n) => placed(n, files.length > 0 ? files : [...this.byFile.keys()]))}${whole.slice(at + numbers!.length)}`;
    });
    return lost ? null : out;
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
