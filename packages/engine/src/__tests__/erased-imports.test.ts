/**
 * Which imports exist at run time. A TypeScript compiler (tsc, Babel, SWC,
 * esbuild) drops an import whose bindings are used only as types, so two
 * modules that import each other's types form no runtime cycle. Found by
 * labelling a public repository's findings: a cycle through `types/` that
 * only types formed was reported as an import cycle.
 */

import { describe, it, expect } from 'vitest';
import { extractTypeScript } from '../extract/typescript.js';

const typeOnly = (path: string, source: string): Record<string, boolean> =>
  Object.fromEntries(extractTypeScript(path, source).imports.map((i) => [i.specifier, i.typeOnly]));

describe('imports erased at compile time', () => {
  it('marks an import whose bindings are used only in types', () => {
    const imports = typeOnly('src/chat.ts', [
      "import { LLMID, ChatMessage } from './index';",
      "import { Tables } from './db';",
      "import * as Shapes from './shapes';",
      'export interface ChatSettings { model: LLMID; last?: ChatMessage }',
      'export type Row = Tables<"chats">;',
      'export function first(list: Shapes.List): Shapes.Item | undefined { return undefined; }',
      'export class Store implements Shapes.Readable { read(): void {} }',
    ].join('\n'));
    expect(imports).toEqual({ './index': true, './db': true, './shapes': true });
  });

  it('keeps an import used as a value anywhere in the file', () => {
    const imports = typeOnly('src/use.tsx', [
      "import { schema } from './schema';",
      "import { Base } from './base';",
      "import { Button } from './button';",
      "import { LIMIT } from './limits';",
      "import { helper } from './helper';",
      "import { Kind } from './kind';",
      "import './polyfill';",
      'export const parse = (x: unknown) => schema.parse(x);',
      'export class Widget extends Base {}',
      'export const View = () => <Button />;',
      'export const config = { LIMIT };',
      'export { helper };',
      'export const kind = (k: Kind) => k === Kind.A;',
    ].join('\n'));
    expect(imports).toEqual({
      './schema': false, './base': false, './button': false, './limits': false, './helper': false, './kind': false, './polyfill': false,
    });
  });

  it('marks inline type imports and type re-exports, and leaves names that only look alike', () => {
    const imports = typeOnly('src/mixed.ts', [
      "import { type A, type B } from './ab';",
      "import { C } from './c';",
      "import { D } from './d';",
      "export type { C };",
      "export { D } from './elsewhere';",
      'export const o = { D: 1 }; o.D;',
    ].join('\n'));
    expect(imports['./ab']).toBe(true);
    expect(imports['./c']).toBe(true);
    expect(imports['./d']).toBe(true);
  });

  it('keeps the JSX factory of a file that has JSX', () => {
    expect(typeOnly('src/App.tsx', "import React from 'react';\nexport const App = () => <div />;\n")).toEqual({ react: false });
    expect(typeOnly('src/Types.tsx', "import React from 'react';\nexport type Props = React.ComponentProps<'div'>;\n")).toEqual({ react: true });
  });

  it('never marks an import in plain JavaScript, which keeps every import', () => {
    expect(typeOnly('src/plain.js', "import { unused } from './x';\nexport const y = 1;\n")).toEqual({ './x': false });
  });
});
