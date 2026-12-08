/**
 * @module @recurrsive/core/utils/secrets
 *
 * Credentials by their shape: high-precision patterns for the keys and tokens
 * providers issue in a recognisable format, applied to raw text so they work
 * for every language and configuration format. One list for every use: the
 * engine's secret scanner reports what they find (with a redacted preview
 * only), and every line of a repository read for a model provider is redacted
 * with them before it is sent, so a finding whose location is a hardcoded
 * credential never hands the credential to the provider.
 */

import type { SecretKind } from '../types/facts.js';

/** Token and key formats, each with the kind of secret it is. Global: a text may hold several. */
export const SECRET_PATTERNS: ReadonlyArray<readonly [SecretKind, RegExp]> = [
  ['aws_access_key', /\b(AKIA|ASIA)[0-9A-Z]{16}\b/g],
  ['anthropic_key', /\bsk-ant-(api|admin)\d{2}-[A-Za-z0-9_-]{80,}\b/g],
  ['openai_key', /\bsk-(proj-|svcacct-|admin-)?[A-Za-z0-9_-]{20,}T3BlbkFJ[A-Za-z0-9_-]{20,}\b/g],
  ['openai_key', /\bsk-proj-[A-Za-z0-9_-]{80,}\b/g],
  ['github_token', /\b(ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{36}\b/g],
  ['github_token', /\bgithub_pat_[A-Za-z0-9_]{60,}\b/g],
  ['stripe_secret_key', /\b(sk|rk)_live_[0-9A-Za-z]{24,}\b/g],
  ['slack_token', /\bxox[baprs]-[0-9]{10,}-[0-9A-Za-z-]{10,}\b/g],
  ['google_api_key', /\bAIza[0-9A-Za-z_-]{35}\b/g],
  ['private_key', /-----BEGIN (RSA |EC |DSA |OPENSSH |PGP |ENCRYPTED )?PRIVATE KEY( BLOCK)?-----/g],
];

/**
 * Names whose string value is a credential (`password = "…"`, `apiKey: '…'`),
 * at the end of a variable, property or key name.
 */
export const SECRET_NAME = /(passw(or)?d|secret|api[_-]?key|access[_-]?token|auth[_-]?token|private[_-]?key|client[_-]?secret)$/i;

/** What may be shown of a secret: its first four characters and its length. */
export function secretPreview(value: string): string {
  return `${value.slice(0, 4)}… (${value.length} chars)`;
}

const PRIVATE_KEY_BEGIN = /-----BEGIN (?:RSA |EC |DSA |OPENSSH |PGP |ENCRYPTED )?PRIVATE KEY(?: BLOCK)?-----/;
const PRIVATE_KEY_END = /-----END (?:RSA |EC |DSA |OPENSSH |PGP |ENCRYPTED )?PRIVATE KEY(?: BLOCK)?-----/;
/** What a line of a private key's material is shown as. */
export const REDACTED_KEY_MATERIAL = '[private key material redacted]';

/** Any token format at all: a line without one is returned as it is, after one test. */
const ANY_TOKEN = new RegExp(SECRET_PATTERNS.filter(([kind]) => kind !== 'private_key').map(([, re]) => `(?:${re.source})`).join('|'));
/** A quoted value assigned to a secret's name: `password = "…"`, `"apiKey": "…"`, `client_secret: '…'`. */
const SECRET_ASSIGNMENT = /([A-Za-z_$][\w$.-]*)(["']?\s*(?::|=|:=|=>)\s*)(["'`])([^"'`\r\n]{8,200})\3/g;

/**
 * One line with every credential in it replaced by its preview (`AKIA… (20
 * chars)`): the token formats above, and a quoted value assigned to a
 * secret's name. A private key's header stays (it says what is there); the
 * material after it on the line does not.
 */
export function redactSecrets(line: string): string {
  let out = line;
  if (ANY_TOKEN.test(out)) {
    for (const [kind, re] of SECRET_PATTERNS) {
      if (kind !== 'private_key') out = out.replace(re, (value) => secretPreview(value));
    }
  }
  const begin = PRIVATE_KEY_BEGIN.exec(out);
  if (begin) {
    const afterHeader = begin.index + begin[0].length;
    const end = PRIVATE_KEY_END.exec(out.slice(afterHeader));
    const material = end ? out.slice(afterHeader, afterHeader + end.index) : out.slice(afterHeader);
    if (/[A-Za-z0-9+/]{16,}/.test(material)) {
      out = `${out.slice(0, afterHeader)}${REDACTED_KEY_MATERIAL}${end ? out.slice(afterHeader + end.index) : ''}`;
    }
  }
  if (/[:=]/.test(out)) {
    out = out.replace(SECRET_ASSIGNMENT, (whole, name: string, op: string, quote: string, value: string) =>
      (SECRET_NAME.test(name) && !value.includes('…') ? `${name}${op}${quote}${secretPreview(value)}${quote}` : whole));
  }
  return out;
}

/**
 * A line of a key's material as files hold it: base64 (alone, or quoted in a
 * string that goes on), or a PEM header field such as `Proc-Type: 4,ENCRYPTED`.
 */
const KEY_MATERIAL = /^[\s"'`]*(?:[A-Za-z0-9+/=]{16,}|(?:Proc-Type|DEK-Info|Comment): \S.*)[\s"'`,;+\\n]*$/;

/**
 * The lines of a file with every credential redacted ({@link redactSecrets}),
 * and the material of a private key, which spans the lines after its header,
 * replaced line by line up to its footer. As many lines as given, in the same
 * order, so line numbers still point where they did. Only lines that look
 * like key material are taken as such: a line that names the header in code
 * (a PEM parser) does not hide the code after it.
 */
export function redactSecretLines(lines: readonly string[]): string[] {
  const out: string[] = [];
  let inKey = false;
  for (const line of lines) {
    if (inKey) {
      const end = PRIVATE_KEY_END.exec(line);
      if (end) {
        inKey = false;
        out.push(redactSecrets(`${line.slice(0, end.index).trim() ? REDACTED_KEY_MATERIAL : line.slice(0, end.index)}${line.slice(end.index)}`));
        continue;
      }
      if (line.trim() === '') {
        out.push(line);
        continue;
      }
      if (KEY_MATERIAL.test(line)) {
        out.push(REDACTED_KEY_MATERIAL);
        continue;
      }
      inKey = false; // not a key after all: code goes on
    }
    const begin = PRIVATE_KEY_BEGIN.exec(line);
    if (begin && !PRIVATE_KEY_END.test(line.slice(begin.index + begin[0].length))) inKey = true;
    out.push(redactSecrets(line));
  }
  return out;
}
