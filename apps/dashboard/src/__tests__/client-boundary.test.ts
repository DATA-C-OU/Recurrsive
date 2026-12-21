/**
 * What the server renders calls no function of a client module. Next.js gives
 * a server component a reference in its place, and calling it throws when the
 * page renders, not when it builds: the not-found page did, on every request.
 * A component is passed, not called, and a hook has its own error at build, so
 * what this refuses is any other value: it belongs in a module without
 * 'use client', where both sides can call it.
 */

import { describe, expect, it } from 'vitest';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import ts from 'typescript';

const SRC = resolve(import.meta.dirname, '..');
const modules = new Map(readdirSync(SRC, { recursive: true, encoding: 'utf8' })
  .filter((f) => /\.tsx?$/.test(f) && !/__tests__|\.test\./.test(f))
  .map((f) => [join(SRC, f), ts.createSourceFile(f, readFileSync(join(SRC, f), 'utf8'), ts.ScriptTarget.Latest, true)]));

const isClient = (sf: ts.SourceFile): boolean => {
  const first = sf.statements[0];
  return !!first && ts.isExpressionStatement(first) && ts.isStringLiteral(first.expression) && first.expression.text === 'use client';
};
const resolved = (from: string, spec: string): string | undefined => {
  const base = spec.startsWith('@/') ? join(SRC, spec.slice(2)) : spec.startsWith('.') ? resolve(dirname(from), spec) : undefined;
  return base && ['.tsx', '.ts', '/index.tsx', '/index.ts'].map((e) => base + e).find((f) => existsSync(f));
};

/** The project's modules a file imports, with the names it takes as values. */
function imports(path: string, sf: ts.SourceFile): Array<{ from: string; names: string[] }> {
  return sf.statements.filter(ts.isImportDeclaration).flatMap((d) => {
    const from = ts.isStringLiteral(d.moduleSpecifier) ? resolved(path, d.moduleSpecifier.text) : undefined;
    const clause = d.importClause;
    if (!from || clause?.isTypeOnly) return [];
    const named = clause?.namedBindings && ts.isNamedImports(clause.namedBindings) ? clause.namedBindings.elements.filter((e) => !e.isTypeOnly).map((e) => (e.propertyName ?? e.name).text) : [];
    return [{ from, names: named }];
  });
}

describe('the line between server and client modules', () => {
  it('is not crossed by a call: no module the server renders takes a plain function from a client one', () => {
    // From every file Next.js renders on the server, through what they import, up to the first client module
    const seen = new Set<string>();
    const queue = [...modules].filter(([path, sf]) => /\/app\//.test(path) && !isClient(sf)).map(([path]) => path);
    expect(queue.length).toBeGreaterThan(0);
    const crossings: string[] = [];
    for (let path = queue.pop(); path; path = queue.pop()) {
      if (seen.has(path)) continue;
      seen.add(path);
      for (const { from, names } of imports(path, modules.get(path)!)) {
        const target = modules.get(from);
        if (!target) continue;
        if (!isClient(target)) queue.push(from);
        else crossings.push(...names.filter((n) => /^[a-z]/.test(n) && !/^use[A-Z]/.test(n)).map((n) => `${path.slice(SRC.length + 1)} takes ${n} from ${from.slice(SRC.length + 1)}`));
      }
    }
    expect(crossings).toEqual([]);
  });
});
