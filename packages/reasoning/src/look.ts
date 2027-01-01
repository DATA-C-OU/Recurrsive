/**
 * What a project already has of what a change is about to bring: how it sets
 * a limit elsewhere, which helper it validates with, where a number it needs
 * is kept. A model that is shown only the lines that are wrong writes a fix
 * of its own making; shown these, it writes the project's.
 *
 * It is told by the same lookups a debate is given evidence by (context.ts):
 * the definition of a name, and every place a text appears, with credentials
 * redacted and nothing read outside the checkout. The first are chosen by
 * rule, from what the rule's advice and its example name; the rest are what
 * the model asks to see. Every file of the project is read for it, so it runs
 * where that much memory can be given back when it is done.
 */

import type { Lookup, RuleExample } from '#core';
import { Checkout, inventory } from '#engine';
import { codeContext, KEYWORDS, MIN_LOOKUP_CHARS, renderEvidence, ShownLines, type CodeContext, type Evidence, type LookupOrigin } from './context.js';

/** Things looked up at once, at most: by rule, and when the model asks. */
const MOST_BY_RULE = 3;
export const MOST_ASKED = 5;
/** A name on more lines than this is everywhere, and says nothing of how this is done here. */
const EVERYWHERE = 40;

/** Lines that were shown already, of a file, from and to. */
export interface ShownStretches {
  file: string;
  stretches: ReadonlyArray<readonly [from: number, to: number]>;
}

/** What to look for, on behalf of a change to `from`. */
export interface LooksFor {
  from: LookupOrigin;
  shown: readonly ShownStretches[];
  /** Names to look for by rule: those the project has, the first few. */
  names?: readonly string[];
  /** What the model asks to see: each is answered, "nowhere" too. */
  asked?: readonly Lookup[];
}

/** What was found: as the model reads it, and the places it is at. */
export interface Looked {
  text: string;
  places: string[];
}

/** A line of code without what stands between quotes or in a comment. */
const codeOf = (line: string): string => line.replace(/(["'`])(?:(?!\1)[^\\]|\\.)*\1/g, '""').replace(/(?:\/\/|(?:^|\s)#).*$/, '');
/** The names a line sets, calls, takes of something or draws: what says how a thing is done, and not what it is called here. */
const doneWith = (line: string): string[] => [...codeOf(line).matchAll(/(?<=\.)[A-Za-z_$][\w$]*|(?<=<)[a-z][\w]*|(?<![\w$])[A-Za-z_$][\w$]*(?=\(|\s*:|=)/g)].map((m) => m[0]);

/** What a rule's advice and its example say a fix is made with: the names between backticks, and those the example's new lines bring. */
export function namesOfAFix(advice: string, example: RuleExample | undefined): string[] {
  const lines = example?.files.flatMap((f) => f.change.split('\n')) ?? [];
  const before = new Set(lines.filter((l) => !l.startsWith('+')).flatMap(doneWith));
  const named = [...advice.matchAll(/`([^`]+)`/g)].flatMap((m) => m[1]!.match(/[A-Za-z_$][\w$]*/g) ?? []);
  const brought = lines.filter((l) => l.startsWith('+')).flatMap((l) => doneWith(l.slice(1))).filter((name) => !before.has(name));
  return [...new Set([...named, ...brought])].filter((name) => name.length >= MIN_LOOKUP_CHARS && !KEYWORDS.has(name));
}

/** Look for them in the project at `root`. */
export async function lookInto(root: string, { from, shown, names = [], asked = [] }: LooksFor): Promise<Looked> {
  const files = await inventory(root);
  const checkout = new Checkout(root);
  await checkout.load([...files.map((f) => f.path), from.file]);
  // A name no symbol table holds is found by how its language declares it: no analysis is needed to answer
  const over = (its: typeof files) => codeContext(checkout, { files: its, symbols: [], imports: [], packages: [] });
  const everything = over(files);
  const already = new ShownLines();
  for (const { file, stretches } of shown) {
    const lines = checkout.lines(file) ?? [];
    for (const [a, b] of stretches) already.add(file, { lines: lines.slice(a - 1, b).map((text, i) => ({ n: a + i, text })) });
  }
  // How it is done here is what the project's own code says, by the whole name: not a lockfile, nor `setTimeout` for `Timeout`
  const own = files.filter((f) => f.role === 'source');
  const ofOwn = over(own);
  const used = (name: string): boolean => {
    const whole = new RegExp(`(?<![\\w$])${name.replaceAll('$', '\\$')}(?![\\w$])`);
    const may = checkout.thatMayHold(name);
    return own.some((f) => may.has(f.path) && checkout.lines(f.path)?.some((line, i) => whole.test(line) && !already.has(f.path, i + 1)));
  };
  const byRule = names.filter((name) => ofOwn.onAtMost(EVERYWHERE, name, already) && used(name)).slice(0, MOST_BY_RULE);
  const answered = (context: CodeContext, lookup: Lookup): Evidence[] => {
    const evidence = context.answer(lookup, from, already);
    for (const e of evidence) if (e.file) already.add(e.file, e.excerpt);
    return evidence;
  };
  const found = [...byRule.flatMap((term) => answered(ofOwn, { kind: 'mentions', term })), ...asked.slice(0, MOST_ASKED).flatMap((lookup) => answered(everything, lookup))];
  return {
    text: found.map(renderEvidence).join('\n\n'),
    places: [...new Set(found.filter((e) => e.excerpt.lines.length > 0).map((e) => `${e.file}:${e.line ?? e.excerpt.lines[0]!.n}`))],
  };
}
