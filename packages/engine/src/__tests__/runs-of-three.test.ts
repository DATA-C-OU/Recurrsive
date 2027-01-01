/** What the tables of a file rule out: never a file that holds the text. */

import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { canHold, runsOf, tableOf } from '../runs-of-three.js';

const SRC = join(__dirname, '..');
const texts = readdirSync(SRC, { recursive: true, encoding: 'utf8' }).filter((f) => f.endsWith('.ts')).map((f) => readFileSync(join(SRC, f), 'utf8'));

describe('the runs of three characters a file is made of', () => {
  it('never rule out a file that holds the text, on this package\'s own code', () => {
    const tables = texts.map(tableOf);
    let ruledOut = 0;
    for (const text of ['export function', 'canHold', 'Buffer.alloc', '// ', 'é', '→ ', 'nothing anywhere says this']) {
      const runs = runsOf(text);
      for (const [i, whole] of texts.entries()) {
        if (canHold(tables[i]!, runs)) continue;
        ruledOut++;
        expect(whole.includes(text)).toBe(false);
      }
    }
    expect(ruledOut).toBeGreaterThan(texts.length); // and they do rule out: that is what they are for
  });

  it('say nothing of a text shorter than a run, nor of an empty file', () => {
    expect(canHold(tableOf('abc'), runsOf('zz'))).toBe(true);
    expect(canHold(tableOf(''), runsOf('zzz'))).toBe(false);
  });
});
