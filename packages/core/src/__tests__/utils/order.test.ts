/**
 * Findings are listed the most severe first, then by rule and file, the same
 * way for the same analysis: a page of fifty shows what matters on it.
 */

import { describe, it, expect } from 'vitest';
import type { Finding } from '../../types/findings.js';
import { inListingOrder, inTextOrder } from '../../utils/order.js';

const finding = (id: string, severity: Finding['severity'], rule: string, file: string): Finding => ({
  id, analyzer_id: rule.split('.')[0]!, title: rule, description: '', severity, category: 'security', evidence: [],
  locations: [{ file, start_line: 1 }], confidence: 0.9, tags: [rule], metadata: { rule_id: rule }, created_at: '2026-12-01T07:00:00.000Z',
});

describe('the order findings are listed in', () => {
  it('puts the most severe first, then groups each rule and orders its files', () => {
    const listed = inListingOrder([
      finding('f1', 'medium', 'reliability.timeout', 'b.ts'),
      finding('f2', 'critical', 'security.sql', 'z.ts'),
      finding('f3', 'medium', 'ai.timeout', 'c.ts'),
      finding('f4', 'low', 'docs.env', 'a.ts'),
      finding('f5', 'medium', 'reliability.timeout', 'a.ts'),
      finding('f6', 'high', 'security.ssrf', 'y.ts'),
    ]);
    expect(listed.map((f) => f.id)).toEqual(['f2', 'f6', 'f3', 'f5', 'f1', 'f4']);
  });

  it('does not change the list it is given', () => {
    const given = [finding('a', 'low', 'x.y', 'a.ts'), finding('b', 'critical', 'x.y', 'a.ts')];
    inListingOrder(given);
    expect(given.map((f) => f.id)).toEqual(['a', 'b']);
  });
});

describe('the order text is listed in', () => {
  // A string's own localeCompare, given no language, asks the process for one: a Czech one puts "ch" after "h"
  it('is one order on every machine: English\'s, with "ch" before "d" and a capital beside its small letter', () => {
    const listed = ['h/urls.py', 'ch/urls.py', 'i/urls.py', 'd/urls.py', 'Ch/urls.py', 'c/urls.py'];
    expect([...listed].sort(inTextOrder)).toEqual(['c/urls.py', 'ch/urls.py', 'Ch/urls.py', 'd/urls.py', 'h/urls.py', 'i/urls.py']);
    expect(inTextOrder('a', 'a')).toBe(0);
  });
});
