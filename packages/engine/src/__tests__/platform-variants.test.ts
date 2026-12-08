/**
 * A module written per platform (React Native's resolution) has no file of
 * its own name: `./player` is `player.web.tsx` in a browser and
 * `player.native.tsx` on a phone. The import still names a module of this
 * repository. Read from real files on disk.
 */

import { describe, it, expect, afterAll } from 'vitest';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { extractFacts } from '../facts.js';

const dir = mkdtempSync(join(tmpdir(), 'recurrsive-platforms-'));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

describe('an import of a module written per platform', () => {
  it('resolves to one of its variants, and to the plain file when there is one', async () => {
    mkdirSync(join(dir, 'src'));
    writeFileSync(join(dir, 'package.json'), JSON.stringify({ name: 'app', private: true }));
    writeFileSync(join(dir, 'src/main.ts'), "import { Player } from './player';\nimport { tone } from './sound';\nimport { gone } from './missing';\nexport const start = () => [Player, tone, gone];\n");
    writeFileSync(join(dir, 'src/player.web.tsx'), 'export const Player = () => null;\n');
    writeFileSync(join(dir, 'src/player.native.tsx'), 'export const Player = () => null;\n');
    writeFileSync(join(dir, 'src/sound.ts'), 'export const tone = 1;\n');
    writeFileSync(join(dir, 'src/sound.ios.ts'), 'export const tone = 2;\n');
    const facts = await extractFacts(dir, { gitHistory: false });
    const resolved = Object.fromEntries(facts.imports.filter((i) => i.file === 'src/main.ts').map((i) => [i.specifier, i.resolved]));
    expect(resolved['./player']).toBe('src/player.web.tsx');
    expect(resolved['./sound']).toBe('src/sound.ts');
    expect(facts.files.some((f) => f.path === resolved['./missing'])).toBe(false);
  });
});
