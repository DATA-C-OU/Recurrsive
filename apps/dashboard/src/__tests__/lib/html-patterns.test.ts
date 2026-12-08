/**
 * A form field's `pattern` is compiled by the browser with the `v` flag
 * (anchored, as `^(?:pattern)$`). One that does not compile is ignored
 * without a word: the field then accepts anything. So every pattern in the
 * dashboard is a named constant, and each one compiles as a browser compiles
 * it and accepts what the server accepts.
 */

import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it, expect } from 'vitest';
import { PROVIDER_ID_HTML_PATTERN } from '@/lib/sso';
import { USERNAME_HTML_PATTERN, USERNAME_PATTERN } from '@/lib/validation';

const SRC = join(__dirname, '..', '..');
const asBrowser = (pattern: string) => new RegExp(`^(?:${pattern})$`, 'v');

/** The patterns the dashboard's forms use, by the name the source uses them under. */
const PATTERNS: Record<string, string> = { PROVIDER_ID_HTML_PATTERN, USERNAME_HTML_PATTERN };

function sources(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return entry.name === '__tests__' ? [] : sources(path);
    return /\.tsx?$/.test(entry.name) ? [path] : [];
  });
}

describe('form field patterns', () => {
  it('are all named constants this test knows', () => {
    const used: { file: string; value: string }[] = [];
    for (const file of sources(SRC)) {
      // Code only: prose in a comment may say "pattern: …" too
      const code = readFileSync(file, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|\s)\/\/.*$/gm, '$1');
      // An attribute (pattern="…", pattern={…}) or an input property (pattern: …)
      for (const m of code.matchAll(/\bpattern\s*(?:=\s*\{?|:)\s*("[^"]*"|'[^']*'|[A-Za-z_$][\w$]*)/g)) {
        used.push({ file: file.slice(SRC.length + 1), value: m[1]! });
      }
    }
    expect(used.length).toBeGreaterThan(0);
    expect(used.filter((u) => !(u.value in PATTERNS))).toEqual([]);
  });

  it.each(Object.entries(PATTERNS))('%s compiles the way a browser compiles it', (_name, pattern) => {
    expect(() => asBrowser(pattern)).not.toThrow();
  });

  it('refuses the pattern the SSO form had, which browsers ignored', () => {
    expect(() => asBrowser('[a-z0-9-]+')).toThrow(SyntaxError);
  });

  it('a provider id is what the server accepts', () => {
    const server = /^[a-z0-9][a-z0-9-]{0,62}$/;
    const browser = asBrowser(PROVIDER_ID_HTML_PATTERN);
    for (const id of ['okta', 'entra-id', 'a', '0', `a${'b'.repeat(62)}`, 'Okta', '-okta', 'okta_1', 'okta id', '', `a${'b'.repeat(63)}`, 'ökta']) {
      expect(browser.test(id), id).toBe(server.test(id));
    }
  });

  it('a username is what the username rule accepts', () => {
    const browser = asBrowser(USERNAME_HTML_PATTERN);
    for (const name of ['ada', 'ada.lovelace', 'ada@example.com', 'a-b_c', '9lives', '.ada', '-ada', 'ada lovelace', 'ada/admin', 'adä']) {
      expect(browser.test(name), name).toBe(USERNAME_PATTERN.test(name));
    }
  });
});
