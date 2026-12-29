/**
 * Secrets in source, for every language. High-precision credential patterns
 * (`SECRET_PATTERNS`, one list in @recurrsive/core: the same patterns redact
 * what is sent to a model provider) are applied to raw file content, so they
 * work for every language and config format; a literal given to a secret's
 * name, and the password in a connection string, are judged by
 * `looksLikeRealSecret`. Values are never stored: facts keep a redacted
 * preview only.
 */

import type { SecretFact } from '@recurrsive/core';
import { appendAll, credentialsWritten, isConfiguration, looksLikeRealSecret, namesASecret, SECRET_PATTERNS, secretPreview, type WrittenCredential } from '@recurrsive/core';

/**
 * After a PEM header, the key itself: base64 lines (in source, often after a
 * written `\n`, and through a string's concatenation), past any `Name: value`
 * headers an encrypted or PGP key carries. A header alone, or one followed by
 * `...`, `abc` or nothing, is a placeholder, a format check or a parser's
 * test, not a key.
 */
const KEY_MATERIAL = /^(?:\s|\\[nr]|["'`+,])*(?:[A-Za-z-]+: [^\n\\]*(?:\s|\\[nr])+)*(?:\s|\\[nr]|["'`+,])*[A-Za-z0-9+/=]{40,}/;
export function hasKeyMaterial(content: string, from: number): boolean {
  return KEY_MATERIAL.test(content.slice(from, from + 600));
}

/**
 * Whether a token in a provider's format reads as an issued one: not one that
 * says what it is (AWS's documented `AKIAIOSFODNN7EXAMPLE`, a sample, a
 * placeholder) nor a run of the same few characters (`ghp_aaaa…`), which no
 * issuer's random part is.
 */
export function readsAsIssued(token: string): boolean {
  return !/example|sample|dummy|placeholder|fake/i.test(token) && new Set(token).size >= 8;
}

/**
 * Whether a Google key is one that every visitor of a page is meant to get:
 * in the address of the Maps script, or in the configuration a web app gives
 * to Firebase. What guards those is what they are restricted to, not that
 * nobody knows them.
 */
const isForBrowsers = (content: string, at: number): boolean =>
  /maps\.googleapis\.com\/maps\/api\/js\?[^\s"'`<>]*$/.test(content.slice(Math.max(0, at - 200), at))
  || /\b(?:authDomain|messagingSenderId)\b/.test(content.slice(Math.max(0, at - 600), at + 600));

/**
 * Where a source file holds test code: the items Rust compiles for tests only
 * (`#[cfg(test)]`, most often a `mod tests { … }` at the end of the file), each
 * from its attribute to the end of the item it marks. Strings, characters and
 * comments are skipped, so a brace in them does not end an item early.
 */
export function testRegions(path: string, content: string): Array<readonly [number, number]> {
  if (!path.endsWith('.rs')) return [];
  const regions: Array<readonly [number, number]> = [];
  const attribute = /#\[cfg\(test\)\]/g;
  for (let m = attribute.exec(content); m; m = attribute.exec(content)) {
    const end = itemEnd(content, m.index + m[0].length);
    regions.push([m.index, end]);
    attribute.lastIndex = end;
  }
  return regions;
}

/** Where the Rust item that starts at `from` ends: its closing brace, or the `;` of an item without a body. */
function itemEnd(s: string, from: number): number {
  let depth = 0;
  for (let i = from; i < s.length; i++) {
    const c = s[i]!;
    if (c === '/' && s[i + 1] === '/') { const nl = s.indexOf('\n', i); i = nl < 0 ? s.length : nl; continue; }
    if (c === '/' && s[i + 1] === '*') { const close = s.indexOf('*/', i + 2); i = close < 0 ? s.length : close + 1; continue; }
    if (c === 'r' && /^r#*"/.test(s.slice(i, i + 8)) && !/[\w]/.test(s[i - 1] ?? '')) {
      const hashes = /^r(#*)"/.exec(s.slice(i, i + 8))![1]!;
      const close = s.indexOf(`"${hashes}`, i + hashes.length + 2);
      i = close < 0 ? s.length : close + hashes.length;
      continue;
    }
    if (c === '"') { for (i++; i < s.length && s[i] !== '"'; i++) if (s[i] === '\\') i++; continue; }
    if (c === "'") { const ch = /^'(?:\\.[^']*|[^\\'])'/.exec(s.slice(i, i + 12)); if (ch) i += ch[0].length - 1; continue; }
    if (c === '{') depth++;
    else if (c === '}') { depth--; if (depth === 0) return i + 1; }
    else if (c === ';' && depth === 0) return i + 1;
  }
  return s.length;
}

/** A credential found in a text, with its value: for telling it from another within the analysis, and for nothing that is kept or shown. */
export interface FoundCredential {
  fact: SecretFact;
  value: string;
}

export const scanSecrets = (path: string, content: string): SecretFact[] => secretsIn(path, content).map(({ fact }) => fact);

function secretsIn(path: string, content: string): FoundCredential[] {
  const out: FoundCredential[] = [];
  const tests = testRegions(path, content);
  const inTest = (index: number): boolean => tests.some(([from, to]) => index >= from && index < to);
  const lineStarts = [0];
  for (let i = 0; i < content.length; i++) if (content.charCodeAt(i) === 10) lineStarts.push(i + 1);
  const position = (index: number): { line: number; column: number } => {
    let lo = 0;
    let hi = lineStarts.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (lineStarts[mid]! <= index) lo = mid;
      else hi = mid - 1;
    }
    return { line: lo + 1, column: index - lineStarts[lo]! + 1 };
  };
  for (const [kind, re] of SECRET_PATTERNS) {
    re.lastIndex = 0;
    for (let m = re.exec(content); m; m = re.exec(content)) {
      const value = m[0];
      if (kind === 'private_key' ? !hasKeyMaterial(content, m.index + value.length) : !readsAsIssued(value)) continue;
      if (kind === 'google_api_key' && isForBrowsers(content, m.index)) continue;
      const { line, column } = position(m.index);
      out.push({ value, fact: { kind, preview: secretPreview(value), loc: { file: path, line, column }, ...(inTest(m.index) ? { inTest: true as const } : {}) } });
    }
  }
  // The password in a connection string is one wherever it is written, in code too
  if (content.includes('://') || /\b(?:password|pwd)\s*=/i.test(content)) appendAll(out, written(path, content, isConfiguration(path), (found) => found.name === null));
  return out;
}

/**
 * The credentials written out in a text file that no extractor reads as code:
 * what a configuration gives to a secret's name, in any format, and what the
 * code of any other language does between quotes (`credentialsWritten` in
 * @recurrsive/core, which redacts the same ones wherever the file is shown).
 */
export const scanWrittenCredentials = (path: string, content: string): SecretFact[] => writtenIn(path, content).map(({ fact }) => fact);

const writtenIn = (path: string, content: string): FoundCredential[] =>
  written(path, content, isConfiguration(path), (found, text) => found.name !== null && !COMMENTED.test(text));

/** Every credential in a text, by its format or by what it is given to. */
export const credentialsIn = (path: string, content: string): FoundCredential[] => [...secretsIn(path, content), ...writtenIn(path, content)];

/** A line that is a comment, in any language: what it gives a name is an explanation, or a default nobody uses. */
const COMMENTED = /^\s*(?:#|\/\/|\/\*|\*|;|--|<!--|%|'\s)/;

/** The credentials written in a file that `counts` takes, as facts. */
function written(file: string, content: string, configuration: boolean, counts: (found: WrittenCredential, text: string) => boolean): FoundCredential[] {
  const lines = content.split('\n');
  const tests = testRegions(file, content);
  const startOf = (line: number): number => lines.slice(0, line).reduce((at, text) => at + text.length + 1, 0);
  return credentialsWritten(lines, configuration).filter((found) => counts(found, lines[found.line]!) && !hasAFormat(found.value)).map(({ name, value, line, column }) => ({
    value,
    fact: {
      kind: 'password_assignment', preview: secretPreview(value), ...(name === null ? {} : { name }), ...(configuration ? { inConfiguration: true as const } : {}),
      loc: { file, line: line + 1, column: column + 1 },
      ...(tests.length > 0 && tests.some(([from, to]) => startOf(line) >= from && startOf(line) < to) ? { inTest: true as const } : {}),
    },
  }));
}

/**
 * Whether a literal given to a name is a credential written in the code: the
 * name is a secret's (`password`, `apiKey`), it is a name and not a phrase for
 * people (a catalog's key "Your password" names a label), and the value
 * reads as a real one. The one test both languages' extractors use.
 */
export function assignsSecret(name: string, value: string): boolean {
  return namesASecret(name) && looksLikeRealSecret(value) && !hasAFormat(value);
}

/** Whether a value is in the format of a provider's key: `scanSecrets` finds and judges those, whatever they are given to. */
const hasAFormat = (value: string): boolean => SECRET_PATTERNS.some(([, re]) => value.search(re) >= 0);

/** What is kept of such a value: its first characters and its length. */
export function redact(value: string): string {
  return `${value.slice(0, 4)}… (${value.length} chars)`;
}
