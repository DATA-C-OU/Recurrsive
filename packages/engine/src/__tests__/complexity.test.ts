/**
 * Cognitive complexity (G. Ann Campbell, SonarSource, 2017), the same in
 * TypeScript and Python: each break in the flow adds one plus its nesting,
 * else and else-if add one, a run of one boolean operator adds one. Found by
 * labelling findings: a flat 18-line chain of pattern tests scored like a
 * tangle under cyclomatic complexity, which counts every `||`.
 */

import { describe, it, expect } from 'vitest';
import { extractPython } from '../extract/python.js';
import { extractTypeScript } from '../extract/typescript.js';

const ts = (source: string): Record<string, number> =>
  Object.fromEntries(extractTypeScript('src/f.ts', source).symbols.filter((s) => s.kind === 'function').map((s) => [s.name, s.complexity]));
const py = (source: string): Record<string, number> =>
  Object.fromEntries(extractPython('app/f.py', source).symbols.filter((s) => s.kind === 'function').map((s) => [s.name, s.complexity]));

describe('cognitive complexity', () => {
  it('counts a flat list of tests once each, and a run of one operator once', () => {
    expect(ts([
      'export function role(p: string) {',
      "  if (a(p) || b(p) || c(p)) return 'x';", // if 1, || run 1
      "  if (d(p) && e(p)) return 'y';", // if 1, && run 1
      "  if (f(p) && g(p) || h(p)) return 'z';", // if 1, && run 1, || run 1
      "  return 'w';",
      '}',
    ].join('\n'))).toEqual({ role: 7 });
  });

  it('weighs nesting: the same tests nested cost more', () => {
    expect(ts([
      'export function deep(xs: number[][]) {',
      '  for (const row of xs) {', // 1
      '    for (const x of row) {', // 1 + 1 nesting
      '      if (x > 0) {', // 1 + 2 nesting
      '        try { use(x); } catch { if (x > 9) skip(); }', // catch 1 + 3, if 1 + 4
      '      } else if (x < 0) {', // else-if 1
      '        neg();',
      '      } else {', // else 1
      '        zero();',
      '      }',
      '    }',
      '  }',
      '}',
    ].join('\n'))).toEqual({ deep: 1 + 2 + 3 + 4 + 5 + 1 + 1 });
  });

  it('reads a chained ternary as else-if, and a nested one as nesting', () => {
    expect(ts("export const os = (ua: string) => /Win/.test(ua) ? 'Windows' : /Mac/.test(ua) ? 'macOS' : /Linux/.test(ua) ? 'Linux' : null;")).toEqual({ os: 3 });
    expect(ts("export const pick = (a: boolean, b: boolean) => a ? (b ? 1 : 2) : 3;")).toEqual({ pick: 1 + 2 });
  });

  it('measures a nested function on its own', () => {
    expect(ts('export function outer(xs: number[]) { function inner(x: number) { if (x) { if (x > 1) return 1; } return 0; } return xs.map(inner); }'))
      .toEqual({ outer: 0, inner: 1 + 2 });
  });

  it('measures Python the same way', () => {
    expect(py([
      'def role(p):',
      '    if a(p) or b(p) or c(p):', // if 1, or run 1
      '        return "x"',
      '    elif d(p) and e(p):', // elif 1, and run 1
      '        return "y"',
      '    else:', // else 1
      '        return "z"',
      '',
      'def deep(rows):',
      '    for row in rows:', // 1
      '        for x in row:', // 1 + 1
      '            if x > 0:', // 1 + 2
      '                try:',
      '                    use(x)',
      '                except ValueError:', // 1 + 3
      '                    pass',
      '    return [x for x in rows if x]', // for 1, if 1
    ].join('\n'))).toEqual({ role: 5, deep: 1 + 2 + 3 + 4 + 2 });
  });
});
