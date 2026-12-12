/**
 * The frameworks a project uses, from what it declares and what its code
 * imports: each once, by one name, whichever path found it.
 */

import { describe, it, expect, afterEach } from 'vitest';
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { extractFacts } from '../facts.js';

let dir = '';
afterEach(async () => {
  if (dir) await rm(dir, { recursive: true, force: true });
});

describe('frameworks', () => {
  it('names each framework once, whether a manifest declares it or a file imports it', async () => {
    dir = await mkdtemp(join(tmpdir(), 'recurrsive-frameworks-'));
    await writeFile(join(dir, 'package.json'), JSON.stringify({
      name: 'shop', dependencies: { '@angular/core': '19.0.0', '@remix-run/node': '2.0.0', express: '5.0.0', 'next-auth': '4.0.0' },
    }));
    await mkdir(join(dir, 'src'));
    await writeFile(join(dir, 'src', 'app.ts'), "import { Component } from '@angular/core';\nimport { createSignal } from 'solid-js';\nexport const c = [Component, createSignal];\n");
    const facts = await extractFacts(dir);
    // `next-auth` is not Next.js; `@angular/core` and `@remix-run/node` are the frameworks by their names
    expect(facts.frameworks).toEqual(['angular', 'express', 'remix', 'solid']);
  });
});
