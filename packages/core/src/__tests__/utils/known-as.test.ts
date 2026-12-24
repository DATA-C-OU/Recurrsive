import { describe, expect, it } from 'vitest';
import { knownName, namesOf } from '../../utils/known-as.js';

describe('what the rest of the world calls a problem', () => {
  it('an entry of a catalog has its address there and the tag readers of SARIF know', () => {
    expect(knownName('CWE-89')).toEqual({ name: 'CWE-89', address: 'https://cwe.mitre.org/data/definitions/89.html', tag: 'external/cwe/cwe-089' });
    expect(knownName('CWE-1088').tag).toBe('external/cwe/cwe-1088');
    expect(knownName('WCAG 1.1.1')).toEqual({ name: 'WCAG 1.1.1', address: 'https://www.w3.org/TR/WCAG22/#non-text-content', tag: 'external/wcag/1.1.1' });
  });

  it('any other name is a name, and so is an entry nobody can be led to', () => {
    for (const name of ['SQL injection', 'CWE', 'cwe-89', 'CWE-', 'WCAG 9.9.9']) expect(knownName(name)).toEqual({ name });
    expect(namesOf([knownName('SQLi'), knownName('CWE-89')])).toBe('SQLi, CWE-89');
    expect(namesOf(undefined)).toBe('');
  });
});
