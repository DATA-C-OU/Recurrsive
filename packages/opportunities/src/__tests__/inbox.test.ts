import { describe, it, expect } from 'vitest';
import type { GateHit, Opportunity, OpportunityStatus, Severity } from '@recurrsive/core';
import { inboxOf, INBOX_SECTIONS } from '../inbox.js';
import { OpportunityManager } from '../manager.js';
import { reconcileOpportunities } from '../outcomes.js';

const BEFORE = '2026-12-01T00:00:00.000Z';
const SINCE = '2026-12-20T00:00:00.000Z';
const AFTER = '2026-12-20T00:00:30.000Z';

function opp(id: string, status: OpportunityStatus = 'proposed', overrides: Partial<Opportunity> = {}): Opportunity {
  return {
    id, title: id, type: 'risk', category: 'security', severity: 'medium', problem: '', evidence: [], recommendation: '',
    expected_impact: { summary: '', metrics: [], affected_services: [] }, confidence: 0.9,
    effort: { t_shirt: 'xs', estimated_hours: 1, skills_required: [], dependencies: [] },
    risk: { level: 'medium', description: '', mitigations: [] }, validation: { steps: [], success_criteria: [] },
    rollback: { strategy: 'manual', steps: [] }, reasoning: { proposer: `rule:${id}` },
    locations: [{ file: `src/${id}.ts`, start_line: 7, start_column: 1 }, { file: 'src/other.ts', start_line: 9, start_column: 1 }],
    related: [], status, tags: [id], created_at: BEFORE, updated_at: BEFORE, ...overrides,
  };
}

const hit = (id: string, overrides: Partial<GateHit> = {}): GateHit => ({
  id, title: id, severity: 'high', category: 'security', rule: id, threshold: 'high', stated_by: 'project', ...overrides,
});

/** What a rule that reads the history makes: it leaves as the history moves, not at the next analysis. */
const JUDGED_BY_HISTORY: Partial<Opportunity> = { validation: { steps: [{ description: 'It leaves once 90 days pass without a fix of the file.', type: 'automated_test' }], success_criteria: [], verified_by: 'history' } };

/** The sections as `key: ids`, which is what most of these tests are about. */
const shape = (opportunities: Opportunity[], failing: GateHit[] = []) =>
  Object.fromEntries(inboxOf({ opportunities, failing, since: SINCE }).sections.map((s) => [s.key, s.items.map((i) => i.id)]));

describe('inboxOf', () => {
  it('puts each opportunity once, in the first section it fits, the most pressing section first', () => {
    const all = [
      opp('gone', 'archived', { resolution: 'no_longer_detected', updated_at: AFTER }),
      opp('fixed', 'validated', { validated_at: AFTER, updated_at: AFTER }),
      opp('marked', 'implemented', { implemented_at: BEFORE }),
      opp('accepted', 'accepted'), opp('started', 'in_progress'),
      opp('decide'),
      opp('fails', 'proposed', { severity: 'high' }),
      // Both came back and fails the gate: that it came back is the news
      opp('back', 'proposed', { severity: 'high', came_back_at: AFTER }),
      opp('waits', 'proposed', { severity: 'info' }),
      opp('slow', 'implemented', JUDGED_BY_HISTORY),
    ];
    const inbox = inboxOf({ opportunities: all, failing: [hit('back'), hit('fails')], since: SINCE });
    expect(inbox.sections.map((s) => s.key)).toEqual(Object.keys(INBOX_SECTIONS));
    expect(shape(all, [hit('back'), hit('fails')])).toEqual({
      came_back: ['back'], fails_gate: ['fails'], to_decide: ['decide'], to_fix: ['accepted', 'started'], to_verify: ['marked'],
      to_wait: ['slow'], to_know: ['waits'], verified: ['fixed'], gone: ['gone'],
    });
    expect(inbox.next?.id).toBe('back');
    // What asks something: not what waits for time, what is for information, nor what the analysis closed
    expect(inbox.open).toBe(6);
  });

  it('leaves out what was closed before the latest analysis, and what a person closed', () => {
    expect(shape([
      opp('fixed-before', 'validated', { validated_at: BEFORE }),
      opp('gone-before', 'archived', { resolution: 'no_longer_detected' }),
      opp('rejected', 'rejected', { updated_at: AFTER }),
      opp('put-away', 'archived', { updated_at: AFTER, decision_reason: 'not worth it here' }),
    ])).toEqual({});
  });

  it('keeps the rank order in a section, and says why each stands there and what it asks', () => {
    const { sections } = inboxOf({
      opportunities: [opp('small', 'proposed', { severity: 'low' }), opp('grave', 'proposed', { severity: 'critical' }), opp('own-rule', 'accepted', { severity: 'low' })],
      failing: [hit('own-rule', { severity: 'low', threshold: 'low', stated_by: 'rule' })], since: SINCE,
    });
    expect(sections.map((s) => [s.key, s.items.map((i) => [i.id, i.action])])).toEqual([
      ['fails_gate', [['own-rule', 'fix']]],
      ['to_decide', [['grave', 'decide'], ['small', 'decide']]],
    ]);
    const [own] = sections[0]!.items;
    expect(own!.why).toMatch(/^The gate fails at "low" or above for own-rule\. Rank \d of 3: severity .* = [\d.]+\.$/);
    expect(own!.next).toBe('Fix it, then analyze again: the analysis verifies the fix.');
    const [grave] = sections[1]!.items;
    expect(grave).toMatchObject({ places: 2, first_place: 'src/grave.ts:7', effort_hours: 1, next: 'Decide: accept it, or reject it with the reason.' });
    expect(grave!.why).toMatch(/^Nobody has decided on it yet\. Rank 1 of 3: /);
  });

  it('what is for information is never what to do next; accepted, it is work like any other', () => {
    const waits: Partial<Opportunity> = { severity: 'info' as Severity };
    const alone = inboxOf({ opportunities: [opp('waits', 'proposed', waits)], failing: [], since: SINCE });
    expect(alone).toMatchObject({ next: null, open: 0 });
    expect(alone.sections[0]!.items[0]).toMatchObject({ action: null, next: '', why: 'Of severity "info": it counts for nothing in the ranking and the health index.' });
    expect(shape([opp('waits', 'accepted', waits)])).toEqual({ to_fix: ['waits'] });
    // The project's own gate may still fail on it
    expect(shape([opp('waits', 'proposed', waits)], [hit('waits', { severity: 'info', threshold: 'info' })])).toEqual({ fails_gate: ['waits'] });
  });

  it('a fix marked done says when, and is what to do next: the analysis that verifies it', () => {
    const { next } = inboxOf({ opportunities: [opp('marked', 'implemented', { implemented_at: BEFORE })], failing: [], since: SINCE });
    expect(next).toMatchObject({ action: 'analyze', why: 'Marked fixed on 2026-12-01.', next: 'Analyze again: the analysis verifies the fix.' });
  });

  it('one that only time can judge asks nothing, and says when it can be known; before it is marked fixed it is work like any other', () => {
    const slow = inboxOf({ opportunities: [opp('slow', 'implemented', { ...JUDGED_BY_HISTORY, implemented_at: BEFORE })], failing: [], since: SINCE });
    expect(slow).toMatchObject({ next: null, open: 0, sections: [{ key: 'to_wait', title: 'Waiting for time' }] });
    expect(slow.sections[0]!.items[0]).toMatchObject({ action: null, why: 'Marked fixed on 2026-12-01.', next: 'It leaves once 90 days pass without a fix of the file.' });
    expect(shape([opp('slow', 'accepted', JUDGED_BY_HISTORY)])).toEqual({ to_fix: ['slow'] });
    // The gate may go on failing on it: that is said, and there is still nothing to do about it
    const failing = inboxOf({ opportunities: [opp('slow', 'implemented', JUDGED_BY_HISTORY)], failing: [hit('slow')], since: SINCE });
    expect(failing).toMatchObject({ next: null, open: 0, sections: [{ key: 'fails_gate', items: [{ action: null, next: 'It leaves once 90 days pass without a fix of the file.' }] }] });
  });

  it('names the first place as every surface does: a file the project does not have is missing, not a line of one', () => {
    const [policy] = inboxOf({
      opportunities: [opp('policy', 'proposed', { locations: [{ file: 'SECURITY.md', start_line: 1, start_column: 1 }] })],
      failing: [], since: SINCE, kept: { files: {}, absent: ['SECURITY.md'] },
    }).sections[0]!.items;
    expect(policy!.first_place).toBe('SECURITY.md (missing)');
  });

  it('what comes first says why even when something decided on ranks above it', () => {
    const inbox = inboxOf({ opportunities: [opp('grave', 'implemented', { severity: 'critical' }), opp('small'), opp('started', 'in_progress', { severity: 'low' })], failing: [], since: SINCE });
    expect(inbox.next).toMatchObject({ id: 'small', ranking: { rank: 2 } });
    expect(inbox.next!.why).toMatch(/^Nobody has decided on it yet\. Rank 2 of 3: /);
    expect(inbox.sections.find((s) => s.key === 'to_fix')!.items[0]!.why).toMatch(/^Being worked on, not fixed yet\. Rank 3 of 3: /);
  });

  it('an open opportunity says what the latest analysis saw its count do, wherever it stands', () => {
    // Found with more places than before: the analysis says so on the opportunity, and the inbox with it
    const before = [opp('grew'), opp('fails', 'accepted')];
    const more = (o: Opportunity): Opportunity => ({ ...o, locations: [...o.locations, { file: 'src/new.ts', start_line: 3, start_column: 1 }] });
    const { opportunities, outcomes } = reconcileOpportunities(before, before.map(more), AFTER, { sameEngine: true });
    expect(outcomes.map((o) => o.kind)).toEqual(['grown', 'grown']);
    const inbox = inboxOf({ opportunities, failing: [hit('fails')], since: SINCE });
    const why = (id: string): string => inbox.sections.flatMap((s) => s.items).find((i) => i.id === id)!.why;
    expect(why('grew')).toMatch(/^Nobody has decided on it yet\. Grew on 2026-12-20: 2 → 3 occurrences\. Rank \d of 2: /);
    expect(why('fails')).toMatch(/^The gate fails at "high" or above\. Grew on 2026-12-20: 2 → 3 occurrences\. Rank \d of 2: /);
  });

  it('what was rejected as a false positive and has more places stands first, with why it is open again', () => {
    const rejected = opp('wrong', 'rejected', { false_positive: true, decision_reason: 'a constant' });
    const more = { ...opp('wrong'), locations: [...rejected.locations, { file: 'src/new.ts', start_line: 3, start_column: 1 }] };
    const { opportunities } = reconcileOpportunities([rejected, opp('other')], [more, opp('other')], AFTER, { sameEngine: true });
    const inbox = inboxOf({ opportunities, failing: [], since: SINCE });
    expect(inbox.sections.map((s) => [s.key, s.items.map((i) => i.id)])).toEqual([['came_back', ['wrong']], ['to_decide', ['other']]]);
    expect(inbox.next).toMatchObject({ id: 'wrong', action: 'decide' });
    expect(inbox.next!.why).toMatch(/^Open again on 2026-12-20: found in 1 more place than when it was rejected as a false positive \(2 → 3 occurrences\)\./);
  });

  it('is empty when there is nothing', () => {
    expect(inboxOf({ opportunities: [], failing: [], since: SINCE })).toEqual({ sections: [], next: null, open: 0 });
  });
});

describe('a fix that was verified', () => {
  it('says what no analysis could see of it, and asks nothing', () => {
    const plan = (check_yourself?: string): Partial<Opportunity> => ({ validated_at: AFTER, resolution: 'verified', validation: { steps: [], success_criteria: [], ...(check_yourself ? { check_yourself } : {}) } });
    const inbox = inboxOf({ opportunities: [opp('leaked', 'validated', plan('Replace the credential.')), opp('typed', 'validated', plan())], failing: [], since: SINCE });
    expect(inbox.open).toBe(0);
    expect(Object.fromEntries(inbox.sections[0]!.items.map((i) => [i.id, [i.action, i.next]]))).toEqual({ leaked: [null, 'Check yourself: Replace the credential.'], typed: [null, ''] });
  });
});

describe('an opportunity that came back', () => {
  it('stands first until somebody decides on it, whatever number of analyses find it again', () => {
    const validated = opp('a', 'validated', { validated_at: BEFORE, resolution: 'verified' });
    const back = reconcileOpportunities([validated], [opp('a')], AFTER).opportunities[0]!;
    expect(back.came_back_at).toBe(AFTER);
    const again = reconcileOpportunities([back], [opp('a')], '2026-12-21T00:00:00.000Z').opportunities[0]!;
    expect(again.came_back_at).toBe(AFTER);
    expect(shape([again])).toEqual({ came_back: ['a'] });

    const manager = new OpportunityManager([again]);
    const accepted = manager.updateStatus('a', 'accepted');
    expect(accepted.came_back_at).toBeUndefined();
    expect(shape([accepted])).toEqual({ to_fix: ['a'] });
  });
});
