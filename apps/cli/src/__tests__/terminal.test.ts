import { describe, expect, it, vi } from 'vitest';
import { banner } from '../output/terminal';

describe('CLI banner', () => {
  it('states the product promise without claiming that re-analysis proves a fix', () => {
    const log = vi.spyOn(console, 'log').mockImplementation(() => undefined);
    try {
      banner();
      const output = log.mock.calls.flat().join('\n');
      expect(output).toContain('RECURRSIVE');
      expect(output).toContain('Prioritize improvement work.');
      expect(output).toContain('See the evidence. Track what changes.');
      expect(output).not.toContain('proof that the fix landed');
    } finally {
      log.mockRestore();
    }
  });
});
