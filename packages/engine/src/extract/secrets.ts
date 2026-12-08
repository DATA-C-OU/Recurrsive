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

export function scanSecrets(path: string, content: string): SecretFact[] {
  const out: SecretFact[] = [];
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
      const { line, column } = position(m.index);
      out.push({ kind, preview: secretPreview(value), loc: { file: path, line, column } });
    }
  }
  return out;
}

const PLACEHOLDER = /(example|sample|dummy|placeholder|changeme|change-me|your[-_ ]|xxx|\*\*\*|<[^>]+>|\$\{|test|fake|mock|redacted|todo|none|null|undefined|secret|password)/i;

/** Whether a string literal assigned to a secret-looking name reads as a real value: not a placeholder, a name, a URL without credentials or prose. */
export function looksLikeRealSecret(value: string): boolean {
  if (value.length < 8 || value.length > 200) return false;
  // identifiers such as `customer_api_key` or `api-token-name` are names, not values
  if (/^[a-z0-9]+([_.-][a-z0-9]+)+$/.test(value)) return false;
  // A word, or words joined as a language joins them, is something said, in any script: "Parolanız", "Mot-de-passe"
  if (/^\p{L}[\p{L}\p{M}]*(?:['’.\-][\p{L}\p{M}]+)*$/u.test(value)) return false;
  // What a value is made of, a letter being a letter in every script (an accented one is no symbol)
  const classes = [/\p{Ll}/u, /\p{Lu}/u, /\p{N}/u, /[^\p{L}\p{M}\p{N}]/u].filter((re) => re.test(value)).length;
  if (classes < 2) return false;
  if (PLACEHOLDER.test(value)) return false;
  if (/^[A-Z_]+$/.test(value)) return false; // env var name, not a value
  if (/^https?:\/\//.test(value) && !/:[^/@]+@/.test(value)) return false;
  if (/\s/.test(value)) return false;
  return new Set(value).size >= 6;
}

/**
 * Whether a literal given to a name is a credential written in the code: the
 * name is a secret's (`password`, `apiKey`), it is a name and not a phrase for
 * people (a catalogue's key "Your password" names a label), and the value
 * reads as a real one. The one test both languages' extractors use.
 */
export function assignsSecret(name: string, value: string): boolean {
  return !/\s/.test(name) && SECRET_NAME.test(name) && looksLikeRealSecret(value);
}

/** What is kept of such a value: its first characters and its length. */
export function redact(value: string): string {
  return `${value.slice(0, 4)}… (${value.length} chars)`;
}
