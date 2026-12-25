/**
 * The one filter every surface lists findings by: what each name asks, that
 * the answer comes in the listing's order, and what "where" takes for a path.
 */

import { describe, expect, it } from 'vitest';
import type { Finding } from '@recurrsive/core';
import { FINDINGS_FILTERS, findingsWhere, placesIn, rulesFound } from '../findings.js';

const finding = (id: string, rule: string, severity: Finding['severity'], files: string[], category: Finding['category'] = 'architecture'): Finding => ({
  id, analyzer_id: rule.split('.')[0]!, title: `Found by ${rule}`, description: '', severity, category, evidence: [],
  locations: files.map((file, i) => ({ file, start_line: i + 1 })), confidence: 0.9, tags: [rule], metadata: { rule_id: rule }, created_at: '2026-12-25T00:00:00.000Z',
});

const all = [
  finding('a', 'architecture.complex-function', 'low', ['src/billing/invoice.ts']),
  finding('b', 'security.sql-built-from-input', 'high', ['src/billing/Orders.ts', 'src/admin/users.ts'], 'security'),
  finding('c', 'architecture.complex-function', 'high', ['src/admin/users.ts']),
  finding('d', 'architecture.import-cycle', 'medium', ['src/billing/invoice.ts', 'src/billing/tax.ts', 'lib/money.ts']),
];
const ids = (findings: Finding[]): string => findings.map((f) => f.id).join('');

describe('a listing of findings, narrowed', () => {
  it('asks nothing when nothing is asked, and answers in the order findings are listed: the most severe first, then by rule', () => {
    expect(ids(findingsWhere(all, {}))).toBe('cbda');
    // an empty text asks nothing, as a filter left out
    expect(ids(findingsWhere(all, { severity: '', rule: '', path: '  ' }))).toBe('cbda');
  });

  it('is narrowed by each name on its own, and by several together', () => {
    expect(ids(findingsWhere(all, { severity: 'high' }))).toBe('cb');
    expect(ids(findingsWhere(all, { category: 'security' }))).toBe('b');
    expect(ids(findingsWhere(all, { dimension: 'security' }))).toBe('b');
    expect(ids(findingsWhere(all, { analyzer: 'security' }))).toBe('b');
    expect(ids(findingsWhere(all, { rule: 'architecture.complex-function' }))).toBe('ca');
    expect(ids(findingsWhere(all, { rule: 'architecture.complex-function', severity: 'low' }))).toBe('a');
    expect(ids(findingsWhere(all, { rule: 'no.such-rule' }))).toBe('');
    // every name a listing can be asked by is one this test asked by
    expect([...FINDINGS_FILTERS].sort()).toEqual(['analyzer', 'category', 'dimension', 'path', 'rule', 'severity']);
  });

  it('is asked where by a text a place\'s path contains: a directory, a file wherever it lies, any of a finding\'s places', () => {
    expect(ids(findingsWhere(all, { path: 'src/billing' }))).toBe('bda');
    expect(ids(findingsWhere(all, { path: 'users.ts' }))).toBe('cb');
    // the third place of a cycle is a place of it
    expect(ids(findingsWhere(all, { path: 'lib/money.ts' }))).toBe('d');
    expect(ids(findingsWhere(all, { path: 'src/nowhere' }))).toBe('');
  });

  it('reads a path as the repository writes it: letter case aside, from ./ or with the other slash', () => {
    for (const path of ['src/billing/orders.ts', 'SRC/Billing/Orders.ts', './src/billing/Orders.ts', 'src\\billing\\Orders.ts', '  src/billing/Orders.ts ']) {
      expect(ids(findingsWhere(all, { path })), path).toBe('b');
    }
  });

  it('gives the places of a finding that lie where was asked, and every one when nothing was', () => {
    const cycle = all[3]!;
    expect(placesIn(cycle, 'src/billing').map((l) => l.file)).toEqual(['src/billing/invoice.ts', 'src/billing/tax.ts']);
    expect(placesIn(cycle, undefined)).toHaveLength(3);
    expect(placesIn(cycle, '')).toHaveLength(3);
    expect(placesIn(cycle, 'docs/')).toEqual([]);
  });

  it('names the rules that found something, the one with the most findings first, with its findings and places', () => {
    expect(rulesFound(all)).toEqual([
      { rule: 'architecture.complex-function', title: 'Found by architecture.complex-function', findings: 2, places: 2 },
      { rule: 'architecture.import-cycle', title: 'Found by architecture.import-cycle', findings: 1, places: 3 },
      { rule: 'security.sql-built-from-input', title: 'Found by security.sql-built-from-input', findings: 1, places: 2 },
    ]);
    expect(rulesFound([])).toEqual([]);
  });
});
