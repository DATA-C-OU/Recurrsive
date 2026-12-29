/**
 * Every extension is code, no code, or of a kind nobody lists, and never two
 * of them: what is said of a file that was not read rests on it.
 */

import { describe, expect, it } from 'vitest';
import { CODE_BY_EXTENSION, CODE_OF_SEVERAL, NO_CODE } from '../file-kinds.js';
import { isProgrammingLanguage, isUnknownKind, languageName, PROGRAMMING_LANGUAGE_BY_EXTENSION, PROGRAMMING_LANGUAGES } from '../index.js';

describe('the kinds of files', () => {
  it('are told once each, and what the product names itself goes first', () => {
    const lists = [Object.keys(CODE_BY_EXTENSION), [...CODE_OF_SEVERAL], [...NO_CODE]];
    const all = lists.flat();
    expect(new Set(all).size).toBe(all.length);
    for (const { extensions } of Object.values(PROGRAMMING_LANGUAGES)) for (const extension of extensions) expect(isProgrammingLanguage(PROGRAMMING_LANGUAGE_BY_EXTENSION.get(extension)!)).toBe(true);
    expect(PROGRAMMING_LANGUAGE_BY_EXTENSION.get('.cs')).toBe('csharp');
  });

  it('name a language as it is written, and a shared extension by itself', () => {
    expect(['.nim', '.elm', '.cob', '.m', '.go'].map((e) => languageName(PROGRAMMING_LANGUAGE_BY_EXTENSION.get(e) ?? e))).toEqual(['Nim', 'Elm', 'COBOL', '.m', 'Go']);
  });

  it('are not known for a language younger than the table, and are for what is no code', () => {
    expect(['.rt', '.antt', '.xyzzy'].every(isUnknownKind)).toBe(true);
    expect(['.ts', '.nim', '.m', '.csv', '.tf', '.mk', '.sh', '.lock', '.pem', '.snap', '.example', '', '.', '.1', '.2024'].filter(isUnknownKind)).toEqual([]);
  });
});
