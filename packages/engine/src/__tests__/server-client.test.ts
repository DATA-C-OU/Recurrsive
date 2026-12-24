/**
 * React's server and client boundary: what the server renders may render or
 * pass what a client module exports, and throws when it calls it.
 */

import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { wayShown, type Finding } from '@recurrsive/core';
import { analyzeProject } from '../index.js';

const RULE = 'reliability.client-function-called-on-server';
let root: string;
beforeEach(async () => { root = await mkdtemp(join(tmpdir(), 'recurrsive-boundary-')); });
afterEach(async () => { await rm(root, { recursive: true, force: true }); });

async function found(files: Record<string, string>): Promise<Finding[]> {
  const project = { 'package.json': JSON.stringify({ name: 'web', private: true, dependencies: { next: '16.0.0' } }), 'tsconfig.json': JSON.stringify({ compilerOptions: { paths: { '@/*': ['./src/*'] } } }), ...files };
  for (const [path, content] of Object.entries(project)) {
    await mkdir(join(root, dirname(path)), { recursive: true });
    await writeFile(join(root, path), content);
  }
  const { findings } = await analyzeProject(root);
  return findings.filter((f) => f.metadata?.['rule_id'] === RULE);
}
const crossings = async (files: Record<string, string>): Promise<string[]> => (await found(files)).map((f) => f.description.split('\n')[0]!).sort();

/** A client module with a component, a plain function and a hook; its directive follows a comment, as it may. */
const UI = `/** Shared pieces. */
'use client';
export function Card({ children }: { children: React.ReactNode }) { return <div>{children}</div>; }
export function buttonClass(kind: string) { return 'button ' + kind; }
export function useOpen() { return false; }
`;

describe('a call from the server into a client module', () => {
  it('is found in what the router renders, through re-exports, namespaces and what a page imports', async () => {
    expect(await crossings({
      'src/components/ui.tsx': UI,
      'src/components/index.ts': "export { buttonClass as buttonStyle, Card } from './ui';\n",
      'src/app/not-found.tsx': "import { buttonClass, Card } from '@/components/ui';\nexport default function NotFound() { return <Card><a className={buttonClass('primary')} href=\"/\">Back</a></Card>; }\n",
      'src/app/about/page.tsx': "import { Banner } from '../../parts/banner';\nexport default function About() { return <Banner />; }\n",
      'src/parts/banner.tsx': "import { buttonStyle } from '@/components';\nimport * as ui from '@/components/ui';\nexport function Banner() { return <a className={buttonStyle('x') + ui.buttonClass('y')} href=\"/\">Go</a>; }\n",
    })).toEqual([
      'src/app/not-found.tsx is rendered on the server and makes 1 call to a client module: buttonClass of src/components/ui.tsx. It throws when it renders.',
      'src/parts/banner.tsx is rendered on the server and makes 2 calls to a client module: buttonStyle of src/components/ui.tsx, ui.buttonClass of src/components/ui.tsx. src/app/about/page.tsx renders it. It throws when it renders.',
    ]);
  });

  it('says the imports that lead there from what the router renders, and nothing where it is that file', async () => {
    const [direct, reached] = (await found({
      'src/components/ui.tsx': UI,
      'src/app/page.tsx': "import { buttonClass } from '@/components/ui';\nimport { Shell } from '@/parts/shell';\nexport default function Home() { return <Shell name={buttonClass('h')} />; }\n",
      'src/parts/shell.tsx': "import type { Name } from './name';\nimport { Banner } from './banner';\nexport function Shell({ name }: { name: Name }) { return <Banner name={name} />; }\n",
      'src/parts/name.ts': 'export type Name = string;\n',
      'src/parts/banner.tsx': "import { buttonClass } from '@/components/ui';\nexport function Banner({ name }: { name: string }) { return <a className={buttonClass(name)} href=\"/\">Go</a>; }\n",
    })).flatMap((f) => f.locations).sort((a, b) => (a.file < b.file ? -1 : 1));
    expect(direct).toMatchObject({ file: 'src/app/page.tsx', start_line: 3 });
    expect(direct).not.toHaveProperty('way');
    expect(reached).toMatchObject({ file: 'src/parts/banner.tsx', start_line: 2 });
    expect(wayShown(reached!.way!)).toBe('imports @/parts/shell (src/app/page.tsx:2) → imports ./banner (src/parts/shell.tsx:2)');
  });

  it('is not rendering one, calling from a client module, or a function only the browser takes', async () => {
    expect(await crossings({
      'src/components/ui.tsx': UI,
      // Rendered and passed, never called
      'src/app/page.tsx': "import { Card } from '@/components/ui';\nimport { Search } from '@/components/search';\nimport { label } from '@/lib/shared';\nexport default function Home() { return <Card><Search title={label('home')} /></Card>; }\n",
      // A client module calls it in the browser, and so does what only that module imports
      'src/components/search.tsx': "'use client';\nimport { buttonClass, useOpen } from './ui';\nimport { Row } from './row';\nexport function Search({ title }: { title: string }) { useOpen(); return <button className={buttonClass('s')}>{title}<Row /></button>; }\n",
      'src/components/row.tsx': "import { buttonClass } from './ui';\nexport function Row() { return <i className={buttonClass('r')} />; }\n",
      // Loaded on both sides: the server takes `label`, and only the browser takes the function that crosses
      'src/lib/shared.ts': "import { buttonClass } from '@/components/ui';\nexport function label(name: string) { return name.toUpperCase(); }\nexport function look() { return buttonClass('z'); }\n",
      // Not the App Router: a page of the older router runs on both sides
      'src/pages/old.tsx': "import { buttonClass } from '@/components/ui';\nexport default function Old() { return <a className={buttonClass('o')} href=\"/\">Old</a>; }\n",
    })).toEqual([]);
  });
});
