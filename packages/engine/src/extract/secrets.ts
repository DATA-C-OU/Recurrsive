/**
 * Secrets in source, for every language. High-precision credential patterns
 * (`SECRET_PATTERNS`, one list in @recurrsive/core: the same patterns redact
 * what is sent to a model provider) are applied to raw file content, so they
 * work for every language and config format; a literal assigned to a
 * secret-looking name is judged by `looksLikeRealSecret`. Values are never
 * stored: facts keep a redacted preview only.
 */

import type { SecretFact } from '@recurrsive/core';
import { SECRET_NAME, SECRET_PATTERNS, secretPreview } from '@recurrsive/core';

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

export function scanSecrets(path: string, content: string): SecretFact[] {
  const out: SecretFact[] = [];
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
      const { line, column } = position(m.index);
      out.push({ kind, preview: secretPreview(value), loc: { file: path, line, column }, ...(inTest(m.index) ? { inTest: true as const } : {}) });
    }
  }
  return out;
}

const PLACEHOLDER = /(example|sample|dummy|placeholder|changeme|change-me|your[-_ ]|xxx|\*\*\*|<[^>]+>|\$\{|test|fake|mock|redacted|todo|none|null|undefined|secret|password)/i;

/** Whether a string literal assigned to a secret-looking name reads as a real value: not a placeholder, a name (an identifier, a URN), an address without credentials or prose. */
export function looksLikeRealSecret(value: string): boolean {
  if (value.length < 8 || value.length > 200) return false;
  // identifiers such as `customer_api_key`, `api-token-name` or a sentinel `__flat_cost__` are names, not values
  if (/^_*[a-z0-9]+([_.-][a-z0-9]+)+_*$/.test(value)) return false;
  // A word, or words joined as a language joins them, is something said, in any script: "Parolanız", "Mot-de-passe"
  if (/^\p{L}[\p{L}\p{M}]*(?:['’.\-][\p{L}\p{M}]+)*$/u.test(value)) return false;
  // What a value is made of, a letter being a letter in every script (an accented one is no symbol)
  const classes = [/\p{Ll}/u, /\p{Lu}/u, /\p{N}/u, /[^\p{L}\p{M}\p{N}]/u].filter((re) => re.test(value)).length;
  if (classes < 2) return false;
  if (PLACEHOLDER.test(value)) return false;
  if (/^[A-Z_]+$/.test(value)) return false; // env var name, not a value
  // A name in a registered namespace says what kind of thing something is: `urn:ietf:params:oauth:token-type:access_token`
  if (/^urn:[a-z0-9][a-z0-9-]{0,31}:/i.test(value)) return false;
  // An address, in any scheme, holds a credential only when one is written in it (`scheme://user:password@host`)
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(value) && !/:[^/@]+@/.test(value)) return false;
  if (/\s/.test(value)) return false;
  return new Set(value).size >= 6;
}

/**
 * Whether a literal given to a name is a credential written in the code: the
 * name is a secret's (`password`, `apiKey`), it is a name and not a phrase for
 * people (a catalog's key "Your password" names a label), and the value
 * reads as a real one. The one test both languages' extractors use.
 */
export function assignsSecret(name: string, value: string): boolean {
  return !/\s/.test(name) && SECRET_NAME.test(name) && looksLikeRealSecret(value);
}

/** What is kept of such a value: its first characters and its length. */
export function redact(value: string): string {
  return `${value.slice(0, 4)}… (${value.length} chars)`;
}
