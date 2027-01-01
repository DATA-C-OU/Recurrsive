/** A secret typed or pasted in a terminal: every character of it is kept, and nothing that ends or corrects it is. */

import { describe, expect, it } from 'vitest';
import { typed } from '../prompt.js';

/** Everything a person's terminal sends, piece by piece, until the line ends. */
const line = (...pieces: string[]): string => pieces.reduce((now, piece) => typed(now, piece).text, '');

describe('what was typed unseen', () => {
  it('is whole when it is pasted, in one piece or in several, and ends with its line', () => {
    expect(typed('', 'a-pasted-key\r')).toEqual({ text: 'a-pasted-key', done: true, stopped: false });
    expect(typed('', 'a-pasted-key\nthe next line')).toEqual({ text: 'a-pasted-key', done: true, stopped: false });
    expect(line('a-pasted', '-key')).toBe('a-pasted-key');
  });

  it('is what was left after erasing, and holds no key that writes nothing', () => {
    expect(line('a', 'b', 'x', '\u007F', 'c')).toBe('abc');
    expect(line('\b', 'a', '\t', 'b')).toBe('ab');
  });

  it('stops where its person stops it', () => {
    expect(typed('abc', '\u0003')).toMatchObject({ done: false, stopped: true });
  });
});
