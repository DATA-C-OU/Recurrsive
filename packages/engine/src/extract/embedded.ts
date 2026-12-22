/**
 * Code that lives inside another kind of file: the script of a Vue or a
 * Svelte component, the frontmatter and the scripts of an Astro one.
 *
 * The code is given back at its place: the file's own text with everything
 * that is not script blanked, line breaks kept. A position in what is then
 * parsed is the same position in the file, so every fact read from a
 * component points at the line a person opens, with no mapping kept beside
 * it. What is blanked is the markup and the styles, which no rule that reads
 * code reads: a rule that reads markup says of these files that it did not.
 *
 * Found by scanning, never by a pattern that can go back over the text: a
 * file's time is bounded by its size.
 */

import type { FileFact } from '@recurrsive/core';
import ts from 'typescript';

/** A component's code, at its place in the file. */
export interface EmbeddedCode {
  /** The file's text with everything but its code blanked: the same length, the same lines. */
  code: string;
  /** What the code is written in: TypeScript when a script says so, or always in Astro. */
  kind: ts.ScriptKind;
}

/** A run of lines of a component that is code: its first and last line, counted from 1, and the side it runs on. */
export type CodeLines = NonNullable<FileFact['codeLines']>[number];

/** A stretch of the file that is code: from `from` up to, not including, `to`. */
interface Span { from: number; to: number }

/** What a script element says of itself: the language of its code, and whether it holds code at all. */
interface ScriptTag {
  /** Where the code starts: after the tag's `>`. */
  codeFrom: number;
  /** `lang`, lower case, or undefined. */
  lang?: string;
  /** `type`, lower case, or undefined. */
  type?: string;
}

/** Types of a script element whose content is code a browser or a bundler runs; any other (`application/ld+json`, a template) is data. */
const CODE_TYPES: ReadonlySet<string> = new Set(['module', 'text/javascript', 'application/javascript', 'text/typescript', 'text/babel']);

const isSpace = (ch: string | undefined): boolean => ch === ' ' || ch === '\t' || ch === '\n' || ch === '\r' || ch === '\f';

/**
 * A `<script …>` tag read from where it opens: its attributes scanned with
 * their quotes, so a `>` inside a value (`generic="T extends Map<string, U>"`)
 * does not end the tag. Undefined when the text there is not a script tag or
 * the tag closes where it opens; null when it never closes, and then no
 * later one does: the rest of the file is its attributes.
 */
function scriptTagAt(text: string, lower: string, at: number): ScriptTag | undefined | null {
  let i = at + '<script'.length;
  const after = lower[i];
  if (after !== '>' && after !== '/' && !isSpace(after)) return undefined;
  const said: Record<string, string> = {};
  while (i < text.length) {
    while (isSpace(text[i])) i++;
    if (text[i] === '>') return { codeFrom: i + 1, ...(said['lang'] ? { lang: said['lang'] } : {}), ...(said['type'] ? { type: said['type'] } : {}) };
    if (text[i] === '/' && text[i + 1] === '>') return undefined; // closed where it opens: it holds nothing
    const nameFrom = i;
    while (i < text.length && !isSpace(text[i]) && text[i] !== '=' && text[i] !== '>' && !(text[i] === '/' && text[i + 1] === '>')) i++;
    if (i === nameFrom) { i++; continue; }
    const name = lower.slice(nameFrom, i);
    while (isSpace(text[i])) i++;
    if (text[i] !== '=') { said[name] = ''; continue; }
    i++;
    while (isSpace(text[i])) i++;
    const quote = text[i];
    if (quote === '"' || quote === "'") {
      const end = text.indexOf(quote, i + 1);
      if (end < 0) return null;
      said[name] = lower.slice(i + 1, end);
      i = end + 1;
    } else if (quote === '{') {
      // Astro and Svelte write a value as an expression: skipped to its closing brace, it names no language
      let depth = 0;
      for (; i < text.length; i++) {
        if (text[i] === '{') depth++;
        else if (text[i] === '}' && --depth === 0) { i++; break; }
      }
    } else {
      const valueFrom = i;
      while (i < text.length && !isSpace(text[i]) && text[i] !== '>') i++;
      said[name] = lower.slice(valueFrom, i);
    }
  }
  return null;
}

/**
 * The script elements of a text from a position on: where each one's code
 * is, and what it says it is written in. A script element inside a comment
 * of the markup (`<!-- <script>…</script> -->`) is none.
 */
function scripts(text: string, lower: string, from: number): Array<Span & { lang?: string }> {
  const found: Array<Span & { lang?: string }> = [];
  let at = from;
  // The next comment of the markup, looked for again only once the reading is past it: undefined when not yet looked for
  let comment: number | undefined;
  for (;;) {
    const open = lower.indexOf('<script', at);
    if (open < 0) break;
    if (comment === undefined || (comment >= 0 && comment < at)) comment = lower.indexOf('<!--', at);
    if (comment >= 0 && comment < open) {
      const end = lower.indexOf('-->', comment + '<!--'.length);
      if (end < 0) break;
      at = end + '-->'.length;
      continue;
    }
    const tag = scriptTagAt(text, lower, open);
    if (tag === null) break;
    if (!tag) { at = open + '<script'.length; continue; }
    const close = lower.indexOf('</script', tag.codeFrom);
    if (close < 0) break;
    // What a type names as data is not code: a JSON-LD block, a template kept in a script element
    if (tag.type === undefined || tag.type === '' || CODE_TYPES.has(tag.type)) found.push({ from: tag.codeFrom, to: close, ...(tag.lang ? { lang: tag.lang } : {}) });
    at = close + '</script'.length;
  }
  return found;
}

/**
 * Astro's frontmatter: the code between the `---` line a file starts with
 * and the next one. Undefined when the file starts with none.
 */
function frontmatter(text: string): Span | undefined {
  let i = text.charCodeAt(0) === 0xfeff ? 1 : 0;
  while (isSpace(text[i])) i++;
  if (!text.startsWith('---', i)) return undefined;
  const lineEnd = text.indexOf('\n', i);
  if (lineEnd < 0 || text.slice(i + 3, lineEnd).trim() !== '') return undefined;
  for (let at = lineEnd + 1; at < text.length;) {
    const next = text.indexOf('\n', at);
    const line = text.slice(at, next < 0 ? text.length : next);
    if (line.trim() === '---') return { from: lineEnd + 1, to: at };
    if (next < 0) break;
    at = next + 1;
  }
  return undefined;
}

/** The text with everything outside the spans blanked: each character a space, each line break kept. */
function keepOnly(text: string, spans: readonly Span[]): string {
  const parts: string[] = [];
  let at = 0;
  const blank = (from: number, to: number): void => {
    // Line breaks stay where they are; every other character becomes one space, so columns hold too
    let lineFrom = from;
    for (let nl = text.indexOf('\n', from); nl >= 0 && nl < to; nl = text.indexOf('\n', nl + 1)) {
      const carriage = nl > lineFrom && text[nl - 1] === '\r';
      parts.push(' '.repeat(nl - lineFrom - (carriage ? 1 : 0)), carriage ? '\r\n' : '\n');
      lineFrom = nl + 1;
    }
    parts.push(' '.repeat(Math.max(0, to - lineFrom)));
  };
  for (const span of spans) {
    blank(at, span.from);
    parts.push(text.slice(span.from, span.to));
    at = span.to;
  }
  blank(at, text.length);
  return parts.join('');
}

const TS_LANGS: ReadonlySet<string> = new Set(['ts', 'tsx', 'typescript']);

/** Where a component file holds code: Astro's frontmatter, and the script elements of any of the three. */
function codeOf(language: string, content: string): { front?: Span; scripts: Array<Span & { lang?: string }> } {
  const front = language === 'astro' ? frontmatter(content) : undefined;
  return { ...(front ? { front } : {}), scripts: scripts(content, content.toLowerCase(), front ? front.to : 0) };
}

/**
 * The code of a component file at its place in the file: the scripts of a
 * Vue or a Svelte component; the frontmatter of an Astro one and the scripts
 * its markup holds. A component with no script gives a text of blanks: it
 * was read, and holds no code.
 */
export function embeddedCode(language: string, content: string): EmbeddedCode {
  const { front, scripts: found } = codeOf(language, content);
  const spans: Span[] = front ? [front, ...found] : found;
  const langs = found.map((s) => s.lang).filter((l) => l !== undefined);
  // Astro's code is TypeScript (its markup is not its script's); a Vue or a Svelte script is what its `lang` says, and JavaScript when it says nothing
  const kind = langs.includes('tsx') ? ts.ScriptKind.TSX
    : language === 'astro' || langs.some((l) => TS_LANGS.has(l)) ? ts.ScriptKind.TS
      : langs.includes('jsx') ? ts.ScriptKind.JSX : ts.ScriptKind.JS;
  return { code: keepOnly(content, spans), kind };
}

/**
 * The lines of a component file that are code, each run with the side it
 * runs on. A script element is sent to the browser: a Vue or a Svelte
 * component's script is the component a browser runs (a server may render it
 * first). An Astro component's frontmatter runs on the server alone. A
 * component with no code gives none.
 */
export function codeLines(language: string, content: string): CodeLines[] {
  const runs: CodeLines[] = [];
  let line = 1;
  let at = 0;
  const lineOf = (offset: number): number => {
    for (let nl = content.indexOf('\n', at); nl >= 0 && nl < offset; nl = content.indexOf('\n', nl + 1)) line++;
    at = offset;
    return line;
  };
  const { front, scripts: found } = codeOf(language, content);
  if (front) runs.push({ first: lineOf(front.from), last: lineOf(front.to), side: 'server' });
  for (const span of found) runs.push({ first: lineOf(span.from), last: lineOf(span.to), side: 'client' });
  return runs;
}
