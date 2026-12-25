/** Where a project stands, from its inbox, and the order that puts first the one that needs someone most. */

import { describe, expect, it } from 'vitest';
import type { InboxItem, InboxSectionKey } from '@recurrsive/opportunities';
import { INBOX_SECTIONS } from '@recurrsive/opportunities';
import type { Opportunity } from '@recurrsive/core';
import { byNeed, foundByRule, standingOf, type ProjectInbox } from '../inbox.js';

const item = (id: string, action: InboxItem['action']): InboxItem => ({
  id, title: id, severity: 'high', category: 'security', status: 'proposed', ranking: { rank: 1, of: 1, formula: '' } as InboxItem['ranking'],
  confidence: 0.9, effort_hours: 1, places: 1, first_place: 'src/a.ts:1', why: '', action, next: '',
});

/** An inbox with so many opportunities in each section; those for information and those closed ask nothing. */
function inbox(counts: Partial<Record<InboxSectionKey, number>>, verdict: 'pass' | 'fail' = 'pass', notJudged: string[] = []): ProjectInbox {
  const asks = (key: InboxSectionKey): InboxItem['action'] => (key === 'to_wait' || key === 'to_know' || key === 'verified' || key === 'gone' ? null : 'decide');
  const sections = (Object.keys(INBOX_SECTIONS) as InboxSectionKey[]).flatMap((key) =>
    (counts[key] ? [{ key, ...INBOX_SECTIONS[key], items: Array.from({ length: counts[key] }, (_, i) => item(`${key}-${i}`, asks(key))) }] : []));
  const asking = sections.flatMap((s) => s.items).filter((i) => i.action !== null);
  return { sections, next: asking[0] ?? null, open: asking.length, gate: { verdict, summary: '', not_judged: notJudged } };
}

describe('where a project stands', () => {
  it('says the verdict and what the inbox asks, counted, never what is only to know or closed', () => {
    const standing = standingOf(inbox({ came_back: 2, to_decide: 5, to_know: 3, verified: 4 }, 'fail'));
    expect(standing).toMatchObject({ asked: '2 came back, 5 to decide', summary: 'Fails the gate: 2 came back, 5 to decide', open: 7, next: { id: 'came_back-0', title: 'came_back-0', severity: 'high', action: 'decide' } });
    expect(standing.asks.map((s) => [s.key, s.count])).toEqual([['came_back', 2], ['to_decide', 5]]);
    expect(standingOf(inbox({ verified: 1 })).summary).toBe('Passes the gate: nothing to do');
  });

  it('has words for every section that can ask something', () => {
    const all = standingOf(inbox({ came_back: 1, fails_gate: 1, to_decide: 1, to_fix: 1, to_verify: 1 }));
    expect(all.asked).toBe('1 came back, 1 to clear for the gate, 1 to decide, 1 accepted, to fix, 1 to verify by an analysis');
  });

  it('says first why the gate fails when deciding what is asked would not clear it', () => {
    expect(standingOf(inbox({}, 'fail', ['None of 6 source files was read.'])).summary).toBe('Fails the gate: None of 6 source files was read.');
    expect(standingOf(inbox({ to_decide: 1 }, 'fail', ['None of 6 source files was read.'])).summary).toBe('Fails the gate: None of 6 source files was read. 1 to decide');
  });

  it('puts first those that fail, then those never analyzed, then those that pass; among each the gravest next thing, then what presses most, then the name', () => {
    const of = (name: string, ...args: Parameters<typeof inbox>) => ({ name, standing: standingOf(inbox(...args)) });
    const list = [
      of('calm', {}), of('quiet', {}), of('one to decide', { to_decide: 1 }), { name: 'new', standing: null },
      { name: 'one critical', standing: { ...standingOf(inbox({ fails_gate: 1 }, 'fail')), next: { id: 'x', title: 'x', severity: 'critical' as const, action: 'decide' as const } } },
      of('fails on two', { fails_gate: 2 }, 'fail'), of('fails on nine', { fails_gate: 9 }, 'fail'), of('one came back', { came_back: 1 }, 'fail'), of('unread', {}, 'fail', ['Not read.']),
    ];
    const order = ['one critical', 'one came back', 'fails on nine', 'fails on two', 'unread', 'new', 'one to decide', 'calm', 'quiet'];
    expect([...list].sort(byNeed).map((p) => p.name)).toEqual(order);
    expect([...list].reverse().sort(byNeed).map((p) => p.name)).toEqual(order);
  });
});

describe('what a rule found', () => {
  it('is said with what became of it: undecided, to fix, fixed, rejected as wrong or as not worth doing', () => {
    const found = (rule: string, status: Opportunity['status'], more: Partial<Opportunity> = {}) => ({ id: `of-${rule}`, tags: [rule], status, locations: [{}, {}], ...more }) as Opportunity;
    expect(foundByRule([
      found('b', 'proposed'), found('a', 'in_progress'), found('c', 'validated'), found('d', 'rejected', { false_positive: true }), found('e', 'rejected', { false_positive: false }), found('f', 'archived'),
    ]).map((f) => [f.rule, f.state, f.places])).toEqual([
      ['a', 'accepted', 2], ['b', 'open', 2], ['c', 'fixed', 0], ['d', 'false_positive', 2], ['e', 'set_aside', 2], ['f', 'set_aside', 2],
    ]);
  });
});
