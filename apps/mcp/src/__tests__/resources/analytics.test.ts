/**
 * The analytics resource's words for how the health score moved. (The
 * resource itself is read against a real server in server-backed.test.ts,
 * where the sample app decides which of these cases occurs.)
 */

import { describe, it, expect } from 'vitest';
import { scoreChange } from '../../resources/analytics.js';

describe('how the health score moved', () => {
  it('says the direction with its sign, and says when nothing moved', () => {
    expect(scoreChange(3)).toBe('+3 since the previous run');
    expect(scoreChange(-2)).toBe('-2 since the previous run');
    // A fix can leave a rounded score where it was: "+0" would read as a gain
    expect(scoreChange(0)).toBe('unchanged since the previous run');
  });

  it('says there is nothing to compare with after a first run', () => {
    expect(scoreChange(null)).toBe('no earlier recorded score');
  });
});
