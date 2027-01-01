/**
 * What a visitor downloads. A module that runs in the browser takes with it
 * everything it imports, and everything that imports: the bar at the top of
 * every page asked the list of pages for five titles, and every visitor of
 * every page downloaded the API reference, the rules and an analysis, 742 KB
 * of script, to read none of it. What the browser needs of the site's data is
 * given to it by the server, or fetched by whoever asks for it.
 */

import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';

const SRC = resolve(import.meta.dirname, '..');
const read = (file: string): ts.SourceFile => ts.createSourceFile(file, readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true);

/** The project's file an import names; none for a package. */
function resolved(from: string, spec: string): string | undefined {
  const base = spec.startsWith('@/') ? join(SRC, spec.slice(2)) : spec.startsWith('.') ? resolve(dirname(from), spec) : undefined;
  return base && ['', '.tsx', '.ts', '/index.tsx', '/index.ts'].map((e) => base + e).find((f) => /\.\w+$/.test(f) && existsSync(f));
}

/** The files a module takes with it: its imports of values. What `import()` names comes when it is asked for. */
const taken = (file: string): string[] => read(file).statements.flatMap((s) => {
  const named = ts.isImportDeclaration(s) ? !s.importClause?.isTypeOnly : ts.isExportDeclaration(s) && !s.isTypeOnly;
  const spec = named ? (s as ts.ImportDeclaration | ts.ExportDeclaration).moduleSpecifier : undefined;
  const to = spec && ts.isStringLiteral(spec) ? resolved(file, spec.text) : undefined;
  // `import { type Page } from` takes nothing either
  const names = ts.isImportDeclaration(s) && s.importClause?.namedBindings && ts.isNamedImports(s.importClause.namedBindings) && !s.importClause.name ? s.importClause.namedBindings.elements : undefined;
  return to && !(names && names.length > 0 && names.every((n) => n.isTypeOnly)) ? [to] : [];
});

/** Each file a module brings to the browser, with the way to it. */
function brought(entry: string): Map<string, string[]> {
  const ways = new Map([[entry, [entry]]]);
  for (const [file, way] of ways) {
    if (!/\.tsx?$/.test(file)) continue;
    for (const to of taken(file)) if (!ways.has(to)) ways.set(to, [...way, to]);
  }
  return ways;
}

const clients = readdirSync(SRC, { recursive: true, encoding: 'utf8' })
  .filter((f) => /\.tsx?$/.test(f) && !f.includes('__tests__'))
  .map((f) => join(SRC, f))
  .filter((f) => /^\s*(?:\/\*[\s\S]*?\*\/\s*)?['"]use client['"]/.test(readFileSync(f, 'utf8')));

describe('what runs in the browser', () => {
  it('brings none of the site\'s data with it', () => {
    const data = clients.flatMap((client) => [...brought(client)]
      .filter(([file]) => file.endsWith('.json') || file.startsWith(join(SRC, 'data')))
      .map(([, way]) => way.map((f) => relative(SRC, f)).join(' → ')));
    expect(data).toEqual([]);
    expect(clients.length).toBeGreaterThanOrEqual(4); // the modules there are
  });
});
