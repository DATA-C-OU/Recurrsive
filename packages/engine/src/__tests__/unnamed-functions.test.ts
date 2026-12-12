/**
 * A function nobody named is still a function somebody has to change: an
 * inline route or tool handler is measured like any other, and is known to
 * the rules when it is complex. Simple callbacks stay out of the symbols.
 */

import { describe, it, expect } from 'vitest';
import { COMPLEX, SCREEN_LINES, isComplexFunction } from '@recurrsive/core';
import { extractTypeScript } from '../extract/typescript.js';

/** A body complex and long enough for the rule: nested branches, well past a screen. */
const tangled = (indent: string): string => Array.from({ length: 6 }, (_, i) => `${indent}if (input.a${i}) {
${indent}  for (const x of input.list${i} ?? []) {
${indent}    if (x.kind === 'k${i}' && x.ok) {
${indent}      while (x.n > 0) { x.n--; if (x.n % 2) total += x.n; else total -= 1; }
${indent}    } else if (x.other) { total += 2; }
${indent}  }
${indent}}`).join('\n');

const symbols = (code: string, path = 'src/server.ts') => extractTypeScript(path, code).symbols.map((s) => ({ name: s.name, complexity: s.complexity, lines: s.lineCount, line: s.loc.line, exported: s.exported }));

describe('functions without a name', () => {
  it('a complex inline handler is measured and named for what it is handed to', () => {
    const found = symbols(`import express from 'express';
const app = express();
app.post('/orders', async (req, res) => {
  const input = req.body; let total = 0;
${tangled('  ')}
  res.json({ total });
});
`);
    expect(found).toHaveLength(1);
    expect(found[0]).toMatchObject({ name: "callback of app.post('/orders') at line 3", line: 3, exported: false });
    expect(found[0]!.complexity).toBeGreaterThanOrEqual(COMPLEX);
    expect(found[0]!.lines).toBeGreaterThan(SCREEN_LINES);
    expect(isComplexFunction({ kind: 'function', complexity: found[0]!.complexity, lineCount: found[0]!.lines })).toBe(true);
  });

  it('is named by the link of a chain that was given a name, by an attribute, or by the function that returns it', () => {
    const code = `import { Command } from 'commander';
export function register(program: Command) {
  program.command('analyze').description('Analyse a repository').option('--gate', 'Fail when the gate fails').action(async (input: any) => {
    let total = 0;
${tangled('    ')}
    return total;
  });
}
defineTool(server, 'get_opportunity_detail', 'Detail of one opportunity', {}, async (input: any) => {
  let total = 0;
${tangled('  ')}
  return total;
});
export function make() {
  return (input: any) => {
    let total = 0;
${tangled('    ')}
    return total;
  };
}
items.forEach((input: any) => {
  let total = 0;
${tangled('  ')}
  return total;
});
`;
    const names = symbols(code).map((s) => s.name.replace(/ at line \d+$/, ''));
    expect(names).toEqual([
      'register',
      "action callback of program.command('analyze')",
      "callback of defineTool('get_opportunity_detail')",
      'make',
      'function returned by make',
      'callback of items.forEach()',
    ]);
    const jsx = symbols(`export function Form() {
  return <button onClick={(input: any) => {
    let total = 0;
${tangled('    ')}
    return total;
  }}>Go</button>;
}
`, 'src/form.tsx').map((s) => s.name.replace(/ at line \d+$/, ''));
    expect(jsx).toEqual(['Form', 'onClick handler']);
  });

  it('a function expression handed to a call under its own name is known by that name, simple or not', () => {
    const found = symbols(`import { memo } from 'react';
export const Row = memo(function Row({ item }: { item: { ok: boolean } }) {
  return item.ok ? 'yes' : 'no';
});
`, 'src/row.tsx');
    expect(found.map((s) => s.name)).toEqual(['Row']);
    expect(found[0]).toMatchObject({ complexity: 1, line: 2 });
  });

  it('a simple callback is no symbol: only what a rule has something to say of is kept', () => {
    const found = symbols(`const app = express();
app.get('/health', (_req, res) => { res.json({ ok: true }); });
const ids = items.filter((x) => x.ok && x.id).map((x) => x.id);
describe('suite', () => {
  it('works', () => { if (ids.length > 0) expect(ids[0]).toBe(1); });
});
`);
    expect(found).toEqual([]);
  });

  it('measures each function on its own: a named function is not charged for the handler inside it, nor the handler for its own callbacks', () => {
    const found = symbols(`export function registerRoutes(app: any) {
  app.put('/projects/:id', async (req: any, res: any) => {
    const input = req.body; let total = 0;
${tangled('    ')}
    input.items.forEach((x: any) => { if (x.a) { if (x.b) total++; } });
    res.json({ total });
  });
}
`);
    const outer = found.find((s) => s.name === 'registerRoutes')!;
    const handler = found.find((s) => s.name.startsWith("callback of app.put('/projects/:id')"))!;
    expect(outer.complexity).toBe(0);
    expect(handler.complexity).toBeGreaterThanOrEqual(COMPLEX);
    expect(found).toHaveLength(2);
  });
});
