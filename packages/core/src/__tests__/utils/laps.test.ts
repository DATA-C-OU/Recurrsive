/** What each part of some work took: the parts are the whole, and one that comes again goes on. */

import { describe, expect, it } from 'vitest';
import { Laps } from '../../utils/laps.js';

describe('Laps', () => {
  it('says the whole and each part of it, in the order they began', () => {
    let at = 0;
    const laps = new Laps(() => at);
    laps.begin('reading');
    at += 62_000;
    laps.begin('the graph');
    at += 8_000;
    laps.begin('reading');
    at += 3_000;
    laps.begin('a moment');
    at += 200;
    expect(laps.said()).toBe('1 min 13 s: reading 1 min 5 s, the graph 8 s');
    expect(laps.said()).toBe('1 min 13 s: reading 1 min 5 s, the graph 8 s');
  });

  it('says the whole alone when no part took a second', () => {
    let at = 0;
    const laps = new Laps(() => at);
    laps.begin('reading');
    at += 320;
    expect(laps.said()).toBe('320 ms');
  });
});
