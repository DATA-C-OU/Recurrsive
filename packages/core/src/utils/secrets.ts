/**
 * @module core/utils/secrets
 *
 * Credentials by their shape: high-precision patterns for the keys and tokens
 * providers issue in a recognizable format, applied to raw text so they work
 * for every language and configuration format. One list for every use: the
 * engine's secret scanner reports what they find (with a redacted preview
 * only), and every line of a repository read for a model provider is redacted
 * with them before it is sent, so a finding whose location is a hardcoded
 * credential never hands the credential to the provider.
 */

import type { SecretKind } from '../types/facts.js';
import { credentialsWritten, saysASecretsName, SECRET_NAME } from './credentials.js';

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

/** What may be shown of a secret: its first characters, four at most and never more than a quarter of it, and its length. */
export function secretPreview(value: string): string {
  return `${value.slice(0, Math.min(4, Math.floor(value.length / 4)))}… (${value.length} chars)`;
}

const PRIVATE_KEY_BEGIN = /-----BEGIN (?:RSA |EC |DSA |OPENSSH |PGP |ENCRYPTED )?PRIVATE KEY(?: BLOCK)?-----/;
const PRIVATE_KEY_END = /-----END (?:RSA |EC |DSA |OPENSSH |PGP |ENCRYPTED )?PRIVATE KEY(?: BLOCK)?-----/;
/** What a line of a private key's material is shown as. */
export const REDACTED_KEY_MATERIAL = '[private key material redacted]';

/** Any token format at all: a line without one is returned as it is, after one test. */
const ANY_TOKEN = new RegExp(SECRET_PATTERNS.filter(([kind]) => kind !== 'private_key').map(([, re]) => `(?:${re.source})`).join('|'));
/**
 * A quoted value assigned to a secret's name: `password = "…"`, `"apiKey": "…"`, `client_secret: '…'`.
 * The name starts at a word's start (the lookbehind): without it, a long run of name characters is
 * tried from each of its positions and the match takes time quadratic in the run's length.
 */
const SECRET_ASSIGNMENT = /(?<![\w$.-])([A-Za-z_$][\w$.-]*)(["']?\s*(?::|=|:=|=>)\s*)(["'`])([^"'`\r\n]{8,})\3/g;
/**
 * A whole line that assigns an unquoted value, as .env, YAML, INI and properties files write it:
 * `DB_PASSWORD=s3cr3t`, `api_key: abc…`. Code (`password: req.body.password,`) is left alone: a value
 * with a call, a template, a separator or an environment reference is not a literal.
 */
const LINE_ASSIGNMENT = /^(\s*(?:export\s+)?)([A-Za-z_][\w.-]*)(\s*[=:]\s*)([^\s"'`#]{8,})(\s*(?:#.*)?)$/;
const NOT_A_LITERAL = /[(){}<>,;$]|^(process\.env|os\.environ|import\.meta|env\.|ENV\[)/;
/** A value that begins as a template's expression (`${hash(password)}`, `{{ .Values.password }}`, `%(password)s`): what is written is code, not a credential. */
const EXPRESSION = /^(?:\$\{|\{\{|<%|%[({])/;
/** The password in a connection string: `postgres://app:s3cr3t@db/app` (the scheme starts where no scheme character precedes it, which keeps the match linear). */
const URL_PASSWORD = /(?<![a-z0-9+.-])([a-z][a-z0-9+.-]*:\/\/[^\s:@/'"`]+:)([^\s@/'"`]+)@/gi;

/**
 * One line with every credential in it replaced by its preview (`AKIA… (20
 * chars)`): the token formats above, and a quoted value assigned to a
 * secret's name. A private key's header stays (it says what is there); the
 * material after it on the line does not.
 */
export function redactSecrets(line: string): string {
  return redactLine(line, secretPreview);
}

/** A line with each credential in it given to `preview`, and what that answers in its place. */
function redactLine(line: string, preview: (value: string) => string): string {
  let out = line;
  if (ANY_TOKEN.test(out)) {
    for (const [kind, re] of SECRET_PATTERNS) {
      if (kind !== 'private_key') out = out.replace(re, (value) => preview(value));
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
  if (/[:=]/.test(out) && saysASecretsName(out)) {
    out = out.replace(SECRET_ASSIGNMENT, (whole, name: string, op: string, quote: string, value: string) =>
      (SECRET_NAME.test(name) && !value.includes('…') && !EXPRESSION.test(value) ? `${name}${op}${quote}${preview(value)}${quote}` : whole));
    const line = LINE_ASSIGNMENT.exec(out);
    if (line && SECRET_NAME.test(line[2]!) && !NOT_A_LITERAL.test(line[4]!) && !line[4]!.includes('…')) {
      out = `${line[1]}${line[2]}${line[3]}${preview(line[4]!)}${line[5]}`;
    }
  }
  if (out.includes('://')) {
    out = out.replace(URL_PASSWORD, (whole, head: string, password: string) =>
      (/^[$<{%]/.test(password) || password.includes('…') ? whole : `${head}${preview(password)}@`));
  }
  return out;
}

/**
 * A line of a key's material as files hold it: base64 (alone, or quoted in a
 * string that goes on), or a PEM header field such as `Proc-Type: 4,ENCRYPTED`.
 */
const KEY_MATERIAL = /^[\s"'`]*(?:[A-Za-z0-9+/=]{16,}|(?:Proc-Type|DEK-Info|Comment): \S.*)[\s"'`,;+\\n]*$/;
/** No line of a key's material is longer (PEM writes 64 characters, OpenSSH 70; quoted in code, a few more). */
const MAX_KEY_LINE = 256;
/** The last, shorter line of a key's material (`AAAAB3==`): taken as material only after a full line of it. */
const KEY_TAIL = /^[\s"'`]*[A-Za-z0-9+/=]+[\s"'`,;+\\n]*$/;

/**
 * A credential that is not also a word: it holds a digit, or letters of both
 * cases and something else. Only such a value is looked for in the rest of
 * the file: a password that reads `password` is everywhere in one.
 */
const TELLING = /\d|(?=.*[a-z])(?=.*[A-Z]).*[^A-Za-z]/;
/** Credentials of one file looked for in its other lines, at most. */
const MOST_LOOKED_FOR = 100;

/**
 * The lines of a file with every credential redacted ({@link redactSecrets}),
 * wherever else in the file it stands (`// the admin's is Sup3r-…` beside the
 * hash of it), and the material of a private key, which spans the lines after its header,
 * replaced line by line up to its footer. As many lines as given, in the same
 * order, so line numbers still point where they did. Only lines that look
 * like key material are taken as such: a line that names the header in code
 * (a PEM parser) does not hide the code after it.
 *
 * @param configuration - Whether the lines are a configuration file's ({@link isConfiguration}), where a value needs no quotes.
 */
export function redactSecretLines(lines: readonly string[], configuration = false): string[] {
  const found = new Set<string>();
  const preview = (value: string): string => {
    if (value.length >= 8 && found.size < MOST_LOOKED_FOR && TELLING.test(value)) found.add(value);
    return secretPreview(value);
  };
  // Those the scanner reports, each where it stands; then what any line that looks like one holds
  const shown = [...lines];
  for (const { value, line, column } of credentialsWritten(lines, configuration).reverse()) {
    shown[line] = `${shown[line]!.slice(0, column)}${preview(value)}${shown[line]!.slice(column + value.length)}`;
  }
  const once = redactedLines(shown, preview);
  if (found.size === 0) return once;
  // The longest first: one credential may be the beginning of another
  const values = [...found].sort((a, b) => b.length - a.length);
  return once.map((line) => values.reduce((shown, value) => (shown.includes(value) ? shown.replaceAll(value, () => secretPreview(value)) : shown), line));
}

function redactedLines(lines: readonly string[], preview: (value: string) => string): string[] {
  const out: string[] = [];
  let inKey = false;
  let material = false; // a full line of the key's material has been seen
  for (const line of lines) {
    if (inKey) {
      const end = PRIVATE_KEY_END.exec(line);
      if (end) {
        inKey = false;
        out.push(redactLine(`${line.slice(0, end.index).trim() ? REDACTED_KEY_MATERIAL : line.slice(0, end.index)}${line.slice(end.index)}`, preview));
        continue;
      }
      if (line.trim() === '') {
        out.push(line);
        continue;
      }
      // A key's line is short: longer lines are not tested (the two patterns would backtrack on a long run of `+`)
      if (line.length <= MAX_KEY_LINE && (KEY_MATERIAL.test(line) || (material && KEY_TAIL.test(line)))) {
        material = true;
        out.push(REDACTED_KEY_MATERIAL);
        continue;
      }
      inKey = false; // not a key after all: code goes on
    }
    const begin = PRIVATE_KEY_BEGIN.exec(line);
    if (begin && !PRIVATE_KEY_END.test(line.slice(begin.index + begin[0].length))) {
      inKey = true;
      material = false;
    }
    out.push(redactLine(line, preview));
  }
  return out;
}
