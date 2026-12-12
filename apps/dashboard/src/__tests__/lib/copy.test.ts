/**
 * What a person reads says what it counts: "3 occurrences", never "3
 * occurrence(s)". `plural()` in lib/format writes a count with its noun, and no
 * text in the dashboard's source writes a word with "(s)" after it.
 */

import { describe, it, expect } from 'vitest';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

const SRC = join(__dirname, '..', '..');

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return name === '__tests__' ? [] : sourceFiles(path);
    return /\.tsx?$/.test(name) ? [path] : [];
  });
}

describe('the copy of the dashboard', () => {
  it('writes counted nouns with plural(), never with "(s)"', () => {
    const hits = sourceFiles(SRC).flatMap((file) =>
      readFileSync(file, 'utf8')
        .split('\n')
        .flatMap((line, i) => (/[a-z]{3,}\(s\)(?=\s+[a-z])/.test(line) && !/\b(?:https?|wss?)\(s\)/.test(line) ? [`${relative(SRC, file)}:${i + 1}`] : [])),
    );
    expect(hits).toEqual([]);
  });

  it('wraps long names where they overflow, never splitting every word at any letter', () => {
    // `break-all` breaks ordinary words mid-letter; `wrap-anywhere` breaks only what does not fit (a path, a key, an address)
    const hits = sourceFiles(SRC).flatMap((file) =>
      readFileSync(file, 'utf8')
        .split('\n')
        .flatMap((line, i) => (/\bbreak-all\b|word-break:\s*break-all/.test(line) ? [`${relative(SRC, file)}:${i + 1}`] : [])),
    );
    expect(hits).toEqual([]);
  });
});
