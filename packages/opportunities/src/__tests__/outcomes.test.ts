import { describe, it, expect } from 'vitest';
import type { Opportunity, OpportunityStatus } from '#core';
import { PRODUCT, calibratedPrecision } from '#core';
import { describeOutcomes, judgeRun, outcomeCounts, outcomeLines, outcomesTogether, reconcileOpportunities, ruleFeedback, settleRun } from '../outcomes.js';

const T0 = '2026-11-01T00:00:00.000Z';
const T1 = '2026-11-27T00:00:00.000Z';

function opp(id: string, occurrences: number, status: OpportunityStatus = 'proposed', reason?: string): Opportunity {
  return {
    id, title: id, type: 'risk', category: 'reliability', severity: 'medium', problem: '', evidence: [], recommendation: '',
    expected_impact: { summary: '', metrics: [], affected_services: [] }, confidence: 0.85,
    effort: { t_shirt: 'xs', estimated_hours: 1, skills_required: [], dependencies: [] },
    risk: { level: 'medium', description: '', mitigations: [] }, validation: { steps: [], success_criteria: [] },
    rollback: { strategy: 'manual', steps: [] }, reasoning: { proposer: `rule:${id}` },
    locations: Array.from({ length: occurrences }, (_, i) => ({ file: `src/${i}.ts`, start_line: 1 })),
    related: [], status, tags: [id], created_at: T0, updated_at: T0, ...(reason ? { decision_reason: reason } : {}),
  };
}

describe('reconcileOpportunities', () => {
  it('carries decisions over to the new run', () => {
    const r = reconcileOpportunities([opp('a', 3, 'accepted', 'do it this sprint')], [opp('a', 3)], T1);
    expect(r.opportunities[0]).toMatchObject({ status: 'accepted', decision_reason: 'do it this sprint', created_at: T0 });
  });

  it('an analysis settles what was decided: there is no decision to undo after it, whatever became of the opportunity', () => {
    const decided = (id: string, status: OpportunityStatus): Opportunity => ({ ...opp(id, 2, status), before_decision: { at: T0, status: 'proposed' } });
    const r = reconcileOpportunities([decided('fixed', 'accepted'), decided('stays', 'accepted'), decided('no', 'rejected')], [opp('stays', 2)], T1);
    expect(r.opportunities.map((o) => [o.id, o.status, o.before_decision])).toEqual([['stays', 'accepted', undefined], ['fixed', 'validated', undefined], ['no', 'rejected', undefined]]);
  });

  it('validates implemented opportunities whose rule no longer fires', () => {
    const r = reconcileOpportunities([opp('a', 4, 'implemented')], [], T1);
    expect(r.opportunities[0]).toMatchObject({ status: 'validated', validated_at: T1, resolution: 'verified' });
    expect(r.opportunities[0]!.actual_impact?.summary).toContain('4 → 0');
    expect(r.outcomes).toEqual([{ opportunityId: 'a', ruleId: 'a', kind: 'validated', before: 4, after: 0, since: T0, at: T1 }]);
  });

  it('records partial progress and keeps the status', () => {
    const r = reconcileOpportunities([opp('a', 5, 'in_progress')], [opp('a', 2)], T1);
    expect(r.opportunities[0]!.status).toBe('in_progress');
    expect(r.opportunities[0]!.actual_impact?.metrics[0]).toMatchObject({ current_value: 2, direction: 'decrease', change_percent: -60 });
    expect(r.outcomes[0]!.kind).toBe('progress');
  });

  it('reopens validated opportunities that regress', () => {
    const r = reconcileOpportunities([opp('a', 0, 'validated')], [opp('a', 1)], T1);
    expect(r.opportunities[0]!.status).toBe('proposed');
    expect(r.opportunities[0]!.decision_reason).toMatch(/^Regressed/);
    expect(r.outcomes[0]!.kind).toBe('regressed');
  });

  it('archives issues that stop firing without a tracked change, without counting them as fixes', () => {
    const r = reconcileOpportunities([opp('a', 2), opp('b', 1, 'rejected', 'false positive')], [], T1);
    const a = r.opportunities.find((o) => o.id === 'a')!;
    expect(a).toMatchObject({ status: 'archived', resolution: 'no_longer_detected' });
    expect(a.decision_reason).toMatch(/No longer detected .* Not counted as a fix/);
    expect(a.actual_impact).toBeUndefined();
    expect(r.opportunities.find((o) => o.id === 'b')!.status).toBe('rejected');
    expect(r.outcomes.map((o) => o.kind)).toEqual(['resolved_untracked']);
  });

  it('reopens a no-longer-detected opportunity that fires again, without calling it a regression', () => {
    const first = reconcileOpportunities([opp('a', 2)], [], T0);
    const again = reconcileOpportunities(first.opportunities, [opp('a', 1)], T1);
    expect(again.opportunities[0]).toMatchObject({ status: 'proposed' });
    expect(again.opportunities[0]!.resolution).toBeUndefined();
    expect(again.outcomes[0]!.kind).toBe('new');
  });

  it("keeps a person's archive decision while the rule still fires", () => {
    const r = reconcileOpportunities([opp('a', 3, 'archived', 'not worth it here')], [opp('a', 3)], T1);
    expect(r.opportunities[0]).toMatchObject({ status: 'archived', decision_reason: 'not worth it here' });
    expect(r.outcomes).toEqual([]);
  });

  describe('when the rule changed between the two analyses', () => {
    const OLD = 'A function or class a module exports that no product code imports';
    const NEW = 'A function or class a module exports that no product code imports; and a whole module no product code imports';
    const by = (o: Opportunity, basis: string): Opportunity => ({ ...o, rule_basis: basis });

    it('a validated opportunity that fires is found by the changed rule, not regressed', () => {
      const validated = by({ ...opp('a', 0, 'validated'), resolution: 'verified', validated_at: T0 }, OLD);
      const r = reconcileOpportunities([validated], [by(opp('a', 2), NEW)], T1);
      expect(r.opportunities[0]).toMatchObject({ status: 'proposed', rule_basis: NEW });
      expect(r.opportunities[0]!.decision_reason).toBe('Found on 2026-11-27 by a rule that has changed since this was validated: 2 occurrences. Not a regression: the two analyses did not check the same thing.');
      expect(r.opportunities[0]!.actual_impact).toBeUndefined();
      // Nothing for the ledger: not a regression, not a fix
      expect(r.outcomes).toEqual([{ opportunityId: 'a', ruleId: 'a', kind: 'new', before: 0, after: 2, at: T1 }]);
      // The same rule: a regression, as before
      expect(reconcileOpportunities([validated], [by(opp('a', 2), OLD)], T1).outcomes[0]!.kind).toBe('regressed');
    });

    it('an opportunity being worked on that no longer fires is not credited as a fix', () => {
      const r = reconcileOpportunities([by(opp('a', 4, 'accepted'), OLD)], [], T1, { ruleBasis: { a: NEW } });
      expect(r.opportunities[0]).toMatchObject({ status: 'archived', resolution: 'no_longer_detected' });
      expect(r.opportunities[0]!.decision_reason).toBe('No longer detected on 2026-11-27 (4 → 0 occurrences): the rule has changed since the analysis before, so this does not show a fix. Not counted as a fix.');
      expect(r.outcomes).toEqual([{ opportunityId: 'a', ruleId: 'a', kind: 'resolved_untracked', before: 4, after: 0, at: T1 }]);
      // The same rule: verified
      expect(reconcileOpportunities([by(opp('a', 4, 'accepted'), OLD)], [], T1, { ruleBasis: { a: OLD } }).outcomes[0]!.kind).toBe('validated');
    });

    it('a count that fell under a changed rule is not progress', () => {
      const r = reconcileOpportunities([by(opp('a', 5, 'in_progress'), OLD)], [by(opp('a', 2), NEW)], T1);
      expect(r.opportunities[0]).toMatchObject({ status: 'in_progress', rule_basis: NEW });
      expect(r.opportunities[0]!.actual_impact).toBeUndefined();
      // The count moved, and it is said why that shows nothing of the code
      expect(r.outcomes).toEqual([{ opportunityId: 'a', ruleId: 'a', kind: 'recounted', before: 5, after: 2, cause: 'rule_changed', at: T1 }]);
      expect(outcomeCounts(r.outcomes[0]!)).toBe('5 → 2 occurrences: the rule that finds it has changed since the analysis before');
      // And one that rose under a changed rule is not the code getting worse
      expect(reconcileOpportunities([by(opp('a', 2), OLD)], [by(opp('a', 5), NEW)], T1).outcomes.map((o) => [o.kind, o.cause])).toEqual([['recounted', 'rule_changed']]);
    });

    it('a rule whose earlier basis is not known is taken as unchanged: what was stored before the basis was kept compares as it did', () => {
      const validated = { ...opp('a', 0, 'validated'), resolution: 'verified' as const };
      expect(reconcileOpportunities([validated], [by(opp('a', 1), NEW)], T1).outcomes[0]!.kind).toBe('regressed');
      expect(reconcileOpportunities([opp('a', 3, 'implemented')], [], T1, { ruleBasis: { a: NEW } }).outcomes[0]!.kind).toBe('validated');
      // …and so is one whose basis now is not known
      expect(reconcileOpportunities([by(opp('a', 3, 'implemented'), OLD)], [], T1).outcomes[0]!.kind).toBe('validated');
    });

    it('a decision a person made stands whatever the rule became', () => {
      const r = reconcileOpportunities([by(opp('a', 3, 'rejected', 'not worth it'), OLD)], [by(opp('a', 5), NEW)], T1);
      expect(r.opportunities[0]).toMatchObject({ status: 'rejected', decision_reason: 'not worth it' });
      expect(r.outcomes).toEqual([]);
    });
  });

  it('reports genuinely new opportunities', () => {
    expect(reconcileOpportunities([], [opp('a', 1)], T1).outcomes[0]!.kind).toBe('new');
  });
});

describe('a count that moves on an opportunity that still fires is always accounted for', () => {
  /** An opportunity that records what the files it was found in held (`src/0.ts`, `src/1.ts`…: content `h0`, `h1`…). */
  const found = (id: string, occurrences: number, status: OpportunityStatus = 'proposed'): Opportunity => {
    const o = opp(id, occurrences, status);
    return { ...o, found_in: Object.fromEntries(o.locations.map((l, i) => [l.file, `h${i}`])) };
  };
  const files = (held: Record<string, string>) => new Map(Object.entries(held).map(([path, hash]) => [path, { hash, ours: true }]));
  const kinds = (r: { outcomes: ReadonlyArray<{ kind: string; cause?: string }> }) => r.outcomes.map((o) => (o.cause ? `${o.kind}: ${o.cause}` : o.kind));
  /** An opportunity that keeps what its rule said it detects. */
  const by = (id: string, occurrences: number, basis = 'what it detected'): Opportunity => ({ ...opp(id, occurrences), rule_basis: basis });

  it('more of it, by the same rule and engine, is said as more: whoever decided on it or not', () => {
    for (const status of ['proposed', 'accepted', 'in_progress', 'implemented'] as const) {
      const r = reconcileOpportunities([opp('a', 2, status)], [opp('a', 5)], T1, { sameEngine: true });
      expect(r.outcomes).toEqual([{ opportunityId: 'a', ruleId: 'a', kind: 'grown', before: 2, after: 5, at: T1 }]);
      expect(r.opportunities[0]).toMatchObject({ status, actual_impact: { summary: 'Grew on 2026-11-27: 2 → 5 occurrences.' } });
      expect(r.opportunities[0]!.actual_impact!.metrics[0]).toMatchObject({ current_value: 5, change_percent: 150, direction: 'increase' });
      expect(describeOutcomes(r.outcomes)).toBe('1 with more occurrences');
    }
  });

  it('more of it found by another version of the engine is not the code getting worse', () => {
    for (const status of ['proposed', 'accepted'] as const) {
      const r = reconcileOpportunities([opp('a', 2, status)], [opp('a', 5)], T1, { sameEngine: false });
      expect(kinds(r)).toEqual(['recounted: engine_changed']);
      expect(r.opportunities[0]!.actual_impact).toBeUndefined();
      expect(outcomeCounts(r.outcomes[0]!)).toBe(`2 → 5 occurrences: another version of ${PRODUCT.name} made the analysis before`);
      expect(describeOutcomes(r.outcomes)).toBe('1 counted differently (not a change to the code)');
    }
  });

  it('a part of it fixed before anyone accepted it is progress, when the code of every file that has fewer changed', () => {
    // src/1.ts and src/2.ts no longer have it: one was changed, the other is gone
    const r = reconcileOpportunities([found('a', 3)], [opp('a', 1)], T1, { files: files({ 'src/0.ts': 'h0', 'src/1.ts': 'changed' }), sameEngine: true });
    expect(r.outcomes).toEqual([{ opportunityId: 'a', ruleId: 'a', kind: 'progress', before: 3, after: 1, at: T1 }]);
    expect(r.opportunities[0]).toMatchObject({ status: 'proposed', actual_impact: { summary: 'Progress on 2026-11-27: 3 → 1 occurrence.' } });
    // one of the two files is as it was: nothing shows that somebody fixed what left it
    const untouched = reconcileOpportunities([found('a', 3)], [opp('a', 1)], T1, { files: files({ 'src/0.ts': 'h0', 'src/1.ts': 'changed', 'src/2.ts': 'h2' }), sameEngine: true });
    expect(kinds(untouched)).toEqual(['recounted: code_unchanged']);
    expect(outcomeCounts(untouched.outcomes[0]!)).toBe('3 → 1 occurrence: the code it left is as it was (a change elsewhere, or time passing)');
    expect(untouched.opportunities[0]!.actual_impact).toBeUndefined();
  });

  it('fewer of what nobody accepted is not progress where nothing shows the code changed', () => {
    const changed = { files: files({ 'src/0.ts': 'h0', 'src/1.ts': 'changed', 'src/2.ts': 'changed' }) };
    // its rule counts commits in a window: time takes its findings away
    expect(kinds(reconcileOpportunities([found('a', 3)], [opp('a', 1)], T1, { ...changed, leaveWithTime: new Set(['a']) }))).toEqual(['recounted: code_unchanged']);
    // another version of the engine made the analysis before
    expect(kinds(reconcileOpportunities([found('a', 3)], [opp('a', 1)], T1, { ...changed, sameEngine: false }))).toEqual(['recounted: engine_changed']);
    // it does not record its files, or the analysis does not say what its files hold
    expect(kinds(reconcileOpportunities([opp('a', 3)], [opp('a', 1)], T1, changed))).toEqual(['recounted: code_unchanged']);
    expect(kinds(reconcileOpportunities([found('a', 3)], [opp('a', 1)], T1))).toEqual(['recounted: code_unchanged']);
    // one that was accepted is credited as before: the work on it was tracked
    expect(kinds(reconcileOpportunities([found('a', 3, 'accepted')], [opp('a', 1)], T1, { sameEngine: false }))).toEqual(['progress']);
  });

  it('what left by a suppression beside a part that left untouched code says both', () => {
    const r = reconcileOpportunities([found('a', 4)], [opp('a', 1)], T1, { files: files({ 'src/0.ts': 'h0', 'src/1.ts': 'h1', 'src/2.ts': 'h2', 'src/3.ts': 'h3' }), suppressed: { before: {}, after: { a: 1 } } });
    expect(r.outcomes).toEqual([{ opportunityId: 'a', ruleId: 'a', kind: 'recounted', before: 4, after: 1, suppressed: 1, cause: 'code_unchanged', at: T1 }]);
    expect(outcomeCounts(r.outcomes[0]!)).toBe('4 → 1 occurrence (2 no longer detected, 1 suppressed in the repository): the code it left is as it was (a change elsewhere, or time passing)');
  });

  it('an opportunity a person set aside or archived is theirs, whatever is added to it: its count is not followed', () => {
    for (const status of ['rejected', 'archived'] as const) {
      const closed = { ...opp('a', 2, status, 'not worth doing'), ...(status === 'rejected' ? { false_positive: false } : {}) };
      const r = reconcileOpportunities([closed], [opp('a', 5)], T1);
      expect(r.outcomes).toEqual([]);
      expect(r.opportunities[0]).toMatchObject({ status, decision_reason: 'not worth doing' });
    }
  });

  it('a rejection as a false positive covers the places it was made about: with more of them it is open again', () => {
    const wrong = (occurrences: number): Opportunity => ({ ...opp('a', occurrences, 'rejected', 'a constant table name'), false_positive: true });
    const r = reconcileOpportunities([wrong(1)], [opp('a', 2)], T1, { sameEngine: true });
    expect(r.outcomes).toEqual([{ opportunityId: 'a', ruleId: 'a', kind: 'grown', before: 1, after: 2, at: T1 }]);
    expect(r.opportunities[0]).toMatchObject({ status: 'proposed', came_back_at: T1, actual_impact: { summary: 'Grew on 2026-11-27: 1 → 2 occurrences.' } });
    expect(r.opportunities[0]!.false_positive).toBeUndefined();
    expect(r.opportunities[0]!.decision_reason).toBe(
      'Open again on 2026-11-27: found in 1 more place than when it was rejected as a false positive (1 → 2 occurrences). That judgment was of the places it had. '
      + `A place accepted on purpose is written in the repository (${PRODUCT.ignoreMarker}) and stays accepted.`);
    // Rejected again, it stands with what it has now
    const again = reconcileOpportunities([{ ...r.opportunities[0]!, status: 'rejected', false_positive: true }], [opp('a', 2)], '2026-11-28T00:00:00.000Z');
    expect(again.outcomes).toEqual([]);
    expect(again.opportunities[0]!.status).toBe('rejected');
    // The same places, or fewer, leave the decision as it is
    for (const now of [1, 3]) expect(reconcileOpportunities([wrong(3)], [opp('a', now)], T1).opportunities[0]).toMatchObject({ status: 'rejected', false_positive: true });
    // More that another rule or another engine sees is not more in the code
    expect(reconcileOpportunities([wrong(1)], [opp('a', 2)], T1, { sameEngine: false }).opportunities[0]!.status).toBe('rejected');
    expect(reconcileOpportunities([{ ...wrong(1), rule_basis: 'what it detected' }], [{ ...opp('a', 2), rule_basis: 'what it detects now' }], T1).opportunities[0]!.status).toBe('rejected');
  });

  it('each outcome is named with its opportunity and its counts, the first ten of them', () => {
    const r = reconcileOpportunities([opp('more', 1), opp('fixed', 2, 'implemented'), by('ruled', 5)], [opp('more', 3), by('ruled', 2, 'what it detects now'), opp('first', 1)], T1);
    const title = (id: string): string | undefined => (id === 'more' ? 'Credentials committed to the repository' : undefined);
    expect(outcomeLines(r.outcomes, title)).toEqual([
      'validated (fixed, confirmed by this run): fixed: 2 → 0 occurrences',
      'with more occurrences: Credentials committed to the repository: 1 → 3 occurrences',
      'counted differently (not a change to the code): ruled: 5 → 2 occurrences: the rule that finds it has changed since the analysis before',
      'new: first: 0 → 1 occurrence',
    ]);
    const many = reconcileOpportunities(Array.from({ length: 13 }, (_, i) => opp(`o${i}`, 1)), Array.from({ length: 13 }, (_, i) => opp(`o${i}`, 2)), T1);
    expect(outcomeLines(many.outcomes, () => undefined)).toHaveLength(11);
    expect(outcomeLines(many.outcomes, () => undefined).at(-1)).toBe('and 3 more');
    expect(outcomeLines([], title)).toEqual([]);
  });

  it('"no change" is said only when no count moved', () => {
    expect(describeOutcomes(reconcileOpportunities([opp('a', 3), opp('b', 2, 'accepted')], [opp('a', 3), opp('b', 2)], T1).outcomes)).toBe('no change');
    const all = reconcileOpportunities(
      [opp('fixed', 2, 'implemented'), opp('fewer', 4, 'accepted'), opp('more', 1), opp('gone', 1), opp('again', 1, 'validated')],
      [opp('fewer', 2), opp('more', 3), opp('again', 1), opp('first', 1)], T1,
    );
    expect(describeOutcomes(all.outcomes)).toBe('1 validated (fixed, confirmed by this run), 1 with fewer occurrences, 1 with more occurrences, 1 regressed, 1 no longer detected (not counted as a fix), 1 new');
  });
});

describe('a fix made before anyone accepted the opportunity', () => {
  /** An opportunity that records what the files it was found in held (`src/0.ts`, `src/1.ts`…: content `h0`, `h1`…). */
  const found = (id: string, occurrences: number, status: OpportunityStatus = 'proposed'): Opportunity => {
    const o = opp(id, occurrences, status);
    return { ...o, found_in: Object.fromEntries(o.locations.map((l, i) => [l.file!, `h${i}`])) };
  };
  /** This analysis's files: those given, each with its content's hash; `ours` unless said otherwise. */
  const files = (held: Record<string, string>, notOurs: string[] = []) => new Map(Object.entries(held).map(([path, hash]) => [path, { hash, ours: !notOurs.includes(path) }]));

  it('is a fix when the code of every file it was found in changed: the person who fixes what the first analysis showed has fixed it', () => {
    const r = reconcileOpportunities([found('a', 2)], [], T1, { files: files({ 'src/0.ts': 'changed', 'src/1.ts': 'changed too' }) });
    expect(r.opportunities[0]).toMatchObject({ status: 'validated', resolution: 'verified', validated_at: T1 });
    expect(r.opportunities[0]!.decision_reason).toBe('Fixed on 2026-11-27 (2 → 0 occurrences) before it was accepted: the rule no longer reports it, and src/0.ts, src/1.ts changed since it did.');
    expect(r.opportunities[0]!.actual_impact?.summary).toBe('Verified by re-analysis: 2 → 0 occurrences.');
    expect(r.outcomes).toEqual([{ opportunityId: 'a', ruleId: 'a', kind: 'validated', before: 2, after: 0, since: T0, at: T1 }]);
  });

  it('is a fix when the file it was found in is gone', () => {
    const r = reconcileOpportunities([found('a', 1)], [], T1, { files: files({}) });
    expect(r.opportunities[0]).toMatchObject({ status: 'validated', resolution: 'verified' });
  });

  it('is a fix when the file a rule said was missing is written, and nothing when it is still missing', () => {
    const missing = { ...opp('a', 1), locations: [{ file: 'README.md', start_line: 1 }], found_in: { 'README.md': '' } };
    expect(reconcileOpportunities([missing], [], T1, { files: files({ 'README.md': 'written' }) }).opportunities[0]).toMatchObject({ status: 'validated', resolution: 'verified' });
    expect(reconcileOpportunities([missing], [], T1, { files: files({}) }).opportunities[0]).toMatchObject({ status: 'archived', resolution: 'no_longer_detected' });
  });

  it('is only "no longer detected" when a file it was found in is as it was: something else made the rule stop', () => {
    for (const held of [{ 'src/0.ts': 'h0', 'src/1.ts': 'h1' }, { 'src/0.ts': 'changed', 'src/1.ts': 'h1' }]) {
      const r = reconcileOpportunities([found('a', 2)], [], T1, { files: files(held) });
      expect(r.opportunities[0]).toMatchObject({ status: 'archived', resolution: 'no_longer_detected' });
      expect(r.opportunities[0]!.decision_reason).toBe('No longer detected on 2026-11-27 (2 → 0 occurrences) with no change to all of the code it was found in: resolved by a change elsewhere, or with time. Not counted as a fix.');
      expect(r.outcomes.map((o) => o.kind)).toEqual(['resolved_untracked']);
    }
  });

  it('is not a fix when the file was not changed but relabeled: one a tool now writes, or copied in, is no longer judged', () => {
    const r = reconcileOpportunities([found('a', 1)], [], T1, { files: files({ 'src/0.ts': '// @generated' }, ['src/0.ts']) });
    expect(r.opportunities[0]).toMatchObject({ status: 'archived', resolution: 'no_longer_detected' });
  });

  it('is not a fix for a rule whose findings leave with time, whatever changed in its files meanwhile', () => {
    const r = reconcileOpportunities([found('a', 1)], [], T1, { files: files({ 'src/0.ts': 'changed' }), leaveWithTime: new Set(['a']) });
    expect(r.opportunities[0]).toMatchObject({ status: 'archived', resolution: 'no_longer_detected' });
  });

  it('is not a fix under a rule that changed, nor where the rule did not run or could not judge the file', () => {
    const changed = { files: files({ 'src/0.ts': 'changed' }) };
    const ruleChanged = reconcileOpportunities([{ ...found('a', 1), rule_basis: 'what it detected' }], [], T1, { ...changed, ruleBasis: { a: 'what it detects now' } });
    expect(ruleChanged.opportunities[0]).toMatchObject({ status: 'archived', resolution: 'no_longer_detected' });
    expect(ruleChanged.opportunities[0]!.decision_reason).toContain('the rule has changed since the analysis before');
    expect(reconcileOpportunities([found('a', 1)], [], T1, { ...changed, rulesRun: new Set() }).opportunities[0]!.status).toBe('proposed');
    expect(reconcileOpportunities([found('a', 1)], [], T1, { ...changed, notAssessed: new Map([['a', new Set(['src/0.ts'])]]) }).opportunities[0]!.status).toBe('proposed');
  });

  it('is not a fix when another version of the engine made the analysis before: what it no longer reports may be what it no longer reads', () => {
    const r = reconcileOpportunities([found('a', 1)], [], T1, { files: files({ 'src/0.ts': 'changed' }), sameEngine: false });
    expect(r.opportunities[0]).toMatchObject({ status: 'archived', resolution: 'no_longer_detected' });
    expect(r.opportunities[0]!.decision_reason).toBe(`No longer detected on 2026-11-27 (1 → 0 occurrences): another version of ${PRODUCT.name} made the analysis before, so this does not show a fix. Not counted as a fix.`);
    // one that was accepted is judged as before: by what its rule says it detects
    expect(reconcileOpportunities([found('a', 1, 'accepted')], [], T1, { files: files({ 'src/0.ts': 'changed' }), sameEngine: false }).opportunities[0]!.status).toBe('validated');
  });

  it('is not claimed of an opportunity that does not record its files, or by an analysis that does not say what its files hold', () => {
    const unrecorded = reconcileOpportunities([opp('a', 1)], [], T1, { files: files({ 'src/0.ts': 'changed' }) });
    expect(unrecorded.opportunities[0]!.decision_reason).toBe(`No longer detected on 2026-11-27 (1 → 0 occurrences) without a tracked change: fixed outside ${PRODUCT.name}, or the rules changed. Not counted as a fix.`);
    expect(reconcileOpportunities([found('a', 1)], [], T1).opportunities[0]).toMatchObject({ status: 'archived', resolution: 'no_longer_detected' });
  });

  it('comes back as a regression when the rule reports it again, as any fix does', () => {
    const fixed = reconcileOpportunities([found('a', 1)], [], T0, { files: files({ 'src/0.ts': 'changed' }) });
    const again = reconcileOpportunities(fixed.opportunities, [found('a', 1)], T1);
    expect(again.opportunities[0]!.status).toBe('proposed');
    expect(again.outcomes[0]!.kind).toBe('regressed');
  });

  it('names a few files and counts the rest', () => {
    const r = reconcileOpportunities([found('a', 5)], [], T1, { files: files({}) });
    expect(r.opportunities[0]!.decision_reason).toContain('and src/0.ts, src/1.ts and 3 more files changed since it did.');
  });
});

describe('reconcileOpportunities: what the analysis did not check', () => {
  it('an opportunity whose rule did not run is carried over unchanged: neither fixed nor gone', () => {
    const previous = [opp('a', 4, 'implemented'), opp('b', 2, 'proposed'), opp('c', 3, 'accepted')];
    const r = reconcileOpportunities(previous, [opp('c', 3)], T1, { rulesRun: new Set(['c']) });
    expect(r.opportunities.find((o) => o.id === 'a')).toMatchObject({ status: 'implemented' });
    expect(r.opportunities.find((o) => o.id === 'a')).not.toHaveProperty('resolution');
    expect(r.opportunities.find((o) => o.id === 'b')).toMatchObject({ status: 'proposed' });
    expect(r.outcomes).toEqual([]);
    // the same run with the rule running: it is verified
    expect(reconcileOpportunities(previous, [opp('c', 3)], T1, { rulesRun: new Set(['a', 'b', 'c']) }).outcomes.map((o) => o.kind).sort()).toEqual(['resolved_untracked', 'validated']);
  });

  it('an opportunity whose rule this version no longer has is closed saying so, with what looks for it now; nothing is credited', () => {
    const previous = [opp('old', 4, 'proposed'), opp('dropped', 2, 'accepted'), opp('off', 1, 'proposed'), opp('old-too', 3, 'rejected')];
    const scope = { rulesRun: new Set(['new']), rules: new Set(['new', 'off']), replacedBy: new Map([['old', 'What it is called now']]) };
    const r = reconcileOpportunities(previous, [], T1, scope);
    const of = (id: string) => r.opportunities.find((o) => o.id === id)!;
    expect(of('old')).toMatchObject({ status: 'archived', resolution: 'no_longer_detected' });
    expect(of('old').decision_reason).toBe(`Closed on 2026-11-27: this version of ${PRODUCT.name} no longer has the rule that found it (old), so no analysis checks it. "What it is called now" looks for this now. Not counted as a fix.`);
    // one a person was working on too: no analysis can ever verify it
    expect(of('dropped')).toMatchObject({ status: 'archived', resolution: 'no_longer_detected' });
    expect(of('dropped').decision_reason).toBe(`Closed on 2026-11-27: this version of ${PRODUCT.name} no longer has the rule that found it (dropped), so no analysis checks it. Not counted as a fix.`);
    // a rule that is only turned off may run again, and a person's decision stands
    expect(of('off')).toMatchObject({ status: 'proposed' });
    expect(of('old-too')).toMatchObject({ status: 'rejected' });
    expect(r.outcomes.map((o) => [o.ruleId, o.kind])).toEqual([['old', 'resolved_untracked'], ['dropped', 'resolved_untracked']]);
    // the next analysis leaves them closed, and says nothing more
    expect(reconcileOpportunities(r.opportunities, [], T1, scope).outcomes).toEqual([]);
  });

  it('a rule that ran on part of what it reads (a shallow clone\'s history) proves what it finds, never an absence', () => {
    const previous = [opp('a', 4, 'implemented'), opp('b', 2, 'proposed'), opp('c', 3, 'accepted')];
    const partial = new Set(['a', 'b', 'c']);
    // not found on the short history: left as they were, no outcome recorded
    const quiet = reconcileOpportunities(previous, [], T1, { rulesRun: partial, partial });
    expect(quiet.opportunities.map((o) => o.status)).toEqual(['implemented', 'proposed', 'accepted']);
    expect(quiet.opportunities.every((o) => o.resolution === undefined)).toBe(true);
    expect(quiet.outcomes).toEqual([]);
    // found on it: what it finds counts (progress on the one being worked on)
    const found = reconcileOpportunities(previous, [opp('c', 1)], T1, { rulesRun: partial, partial });
    expect(found.outcomes.map((o) => o.kind)).toEqual(['progress']);
    // the same absence on a whole history closes them
    expect(reconcileOpportunities(previous, [], T1, { rulesRun: partial }).outcomes.map((o) => o.kind).sort()).toEqual(['resolved_untracked', 'validated', 'validated']);
  });

  it('a rule that could not judge some files this time verifies nothing that left them', () => {
    // a has its 4 locations in src/0.ts … src/3.ts; b its 2 in src/0.ts and src/1.ts
    const previous = [opp('a', 4, 'implemented'), opp('b', 2, 'in_progress')];
    const notAssessed = new Map([['a', new Set(['src/2.ts'])], ['b', new Set(['src/9.ts'])]]);
    const r = reconcileOpportunities(previous, [], T1, { notAssessed });
    // a: one of its files could not be judged, so its absence is not a fix
    expect(r.opportunities.find((o) => o.id === 'a')).toMatchObject({ status: 'implemented' });
    // b: none of its files is among those, so its absence is verified
    expect(r.outcomes).toEqual([{ opportunityId: 'b', ruleId: 'b', kind: 'validated', before: 2, after: 0, since: T0, at: T1 }]);
    // fewer, with a location in a file that could not be judged: no progress is claimed, and the count says why it moved
    expect(reconcileOpportunities([opp('a', 4, 'in_progress')], [opp('a', 1)], T1, { notAssessed }).outcomes).toEqual([
      { opportunityId: 'a', ruleId: 'a', kind: 'recounted', before: 4, after: 1, cause: 'not_judged', at: T1 },
    ]);
  });

  it('every location suppressed in the repository closes it as suppressed, never as a fix', () => {
    const r = reconcileOpportunities([opp('a', 2, 'implemented')], [], T1, { suppressed: { after: { a: 2 } } });
    expect(r.opportunities[0]).toMatchObject({ status: 'archived', resolution: 'suppressed' });
    expect(r.opportunities[0]!.decision_reason).toMatch(/Not counted as a fix/);
    expect(r.outcomes).toEqual([{ opportunityId: 'a', ruleId: 'a', kind: 'suppressed', before: 2, after: 0, at: T1 }]);
    // the suppression is removed and the rule fires again: open again
    const back = reconcileOpportunities(r.opportunities, [opp('a', 2)], '2026-11-28T00:00:00.000Z');
    expect(back.opportunities[0]!.status).toBe('proposed');
  });

  it('locations suppressed since the last run are not progress; a real fix next to them is', () => {
    const suppressedOnly = reconcileOpportunities([opp('a', 5, 'in_progress')], [opp('a', 3)], T1, { suppressed: { before: {}, after: { a: 2 } } });
    expect(suppressedOnly.outcomes).toEqual([{ opportunityId: 'a', ruleId: 'a', kind: 'recounted', before: 5, after: 3, suppressed: 2, cause: 'suppressed', at: T1 }]);
    expect(outcomeCounts(suppressedOnly.outcomes[0]!)).toBe('5 → 3 occurrences: what left was suppressed in the repository');
    expect(suppressedOnly.opportunities[0]!.actual_impact).toBeUndefined();
    const fixedToo = reconcileOpportunities([opp('a', 5, 'in_progress')], [opp('a', 2)], T1, { suppressed: { before: {}, after: { a: 2 } } });
    expect(fixedToo.outcomes[0]!.kind).toBe('progress');
    // a suppression that was already there does not hide progress
    const old = reconcileOpportunities([opp('a', 3, 'in_progress')], [opp('a', 2)], T1, { suppressed: { before: { a: 2 }, after: { a: 2 } } });
    expect(old.outcomes[0]!.kind).toBe('progress');
  });
});

describe('fixes next to a suppression', () => {
  it('an accepted opportunity whose locations were fixed, but for one suppressed with its reason, is validated, and says both counts', () => {
    // The product's own case: 11 loops, 10 fixed, the analyzers' loop suppressed in the repository
    const r = reconcileOpportunities([opp('a', 11, 'accepted')], [], T1, { suppressed: { before: {}, after: { a: 1 } } });
    expect(r.opportunities[0]).toMatchObject({ status: 'validated', resolution: 'verified', validated_at: T1 });
    expect(r.opportunities[0]!.actual_impact?.summary).toBe('Verified by re-analysis: 11 → 0 occurrences (10 fixed, 1 suppressed in the repository).');
    expect(r.outcomes).toEqual([{ opportunityId: 'a', ruleId: 'a', kind: 'validated', before: 11, after: 0, suppressed: 1, since: T0, at: T1 }]);
  });

  it('a suppression that was already there takes nothing from a fix', () => {
    const r = reconcileOpportunities([opp('a', 2, 'accepted')], [], T1, { suppressed: { before: { a: 1 }, after: { a: 1 } } });
    expect(r.outcomes).toEqual([{ opportunityId: 'a', ruleId: 'a', kind: 'validated', before: 2, after: 0, since: T0, at: T1 }]);
    expect(r.opportunities[0]!.actual_impact?.summary).toBe('Verified by re-analysis: 2 → 0 occurrences.');
  });

  it('what nobody was working on is "no longer detected" beside the suppressed ones, never "fixed"', () => {
    const r = reconcileOpportunities([opp('a', 3, 'proposed')], [], T1, { suppressed: { before: {}, after: { a: 1 } } });
    expect(r.opportunities[0]).toMatchObject({ status: 'archived', resolution: 'no_longer_detected' });
    expect(r.opportunities[0]!.decision_reason).toBe(`No longer detected on 2026-11-27 (3 → 0 occurrences (2 no longer detected, 1 suppressed in the repository)) without a tracked change: fixed outside ${PRODUCT.name}, or the rules changed. Not counted as a fix.`);
    expect(r.outcomes[0]).toMatchObject({ kind: 'resolved_untracked', before: 3, after: 0, suppressed: 1 });
  });

  it('progress says how many were fixed and how many suppressed', () => {
    const r = reconcileOpportunities([opp('a', 5, 'in_progress')], [opp('a', 2)], T1, { suppressed: { before: {}, after: { a: 2 } } });
    expect(r.outcomes).toEqual([{ opportunityId: 'a', ruleId: 'a', kind: 'progress', before: 5, after: 2, suppressed: 2, at: T1 }]);
    expect(r.opportunities[0]!.actual_impact?.summary).toBe('Progress on 2026-11-27: 5 → 2 occurrences (1 fixed, 2 suppressed in the repository).');
  });

  it('more suppressions than locations that left hide no more than left', () => {
    // 4 → 3 while 2 were suppressed: one of the suppressed is a location found since; nothing was fixed
    expect(reconcileOpportunities([opp('a', 4, 'accepted')], [opp('a', 3)], T1, { suppressed: { before: {}, after: { a: 2 } } }).outcomes).toEqual([
      { opportunityId: 'a', ruleId: 'a', kind: 'recounted', before: 4, after: 3, suppressed: 1, cause: 'suppressed', at: T1 },
    ]);
    // an opportunity with no locations of its own (a project-level finding) that stops firing was not "suppressed"
    const r = reconcileOpportunities([opp('a', 0, 'accepted')], [], T1, { suppressed: { before: {}, after: { a: 1 } } });
    expect(r.outcomes[0]).toMatchObject({ kind: 'validated', before: 0, after: 0 });
  });

  it('writes an outcome\'s counts one way', () => {
    expect(outcomeCounts({ kind: 'validated', before: 4, after: 0 })).toBe('4 → 0 occurrences');
    expect(outcomeCounts({ kind: 'progress', before: 4, after: 1 })).toBe('4 → 1 occurrence');
    expect(outcomeCounts({ kind: 'validated', before: 11, after: 0, suppressed: 1 })).toBe('11 → 0 occurrences (10 fixed, 1 suppressed in the repository)');
    expect(outcomeCounts({ kind: 'resolved_untracked', before: 3, after: 0, suppressed: 1 })).toBe('3 → 0 occurrences (2 no longer detected, 1 suppressed in the repository)');
  });
});

describe('a person\'s rejection', () => {
  it('keeps its false-positive answer across analyses', () => {
    const r = reconcileOpportunities([{ ...opp('a', 2, 'rejected', 'fixture'), false_positive: true }], [opp('a', 2)], T1);
    expect(r.opportunities[0]).toMatchObject({ status: 'rejected', false_positive: true, decision_reason: 'fixture' });
  });
});

describe('calibration', () => {
  it('counts confirmations and false-positive rejections per rule', () => {
    const fb = ruleFeedback([
      opp('a', 1, 'validated'),
      opp('a', 1, 'implemented'),
      { ...opp('b', 1, 'rejected', 'generated code'), false_positive: true },
      { ...opp('b', 1, 'rejected', 'not now'), false_positive: false },
      // the answer counts, not the reason's words
      { ...opp('c', 1, 'rejected', 'a false positive? no, just not now'), false_positive: false },
    ]);
    // c has no decision that says anything about the rule: nothing to calibrate, and no claim that it was
    expect(fb).toEqual({ a: { confirmed: 2, falsePositive: 0 }, b: { confirmed: 0, falsePositive: 1 } });
    expect(ruleFeedback([opp('d', 3), opp('e', 1, 'archived')])).toEqual({});
  });

  it('moves precision towards observed outcomes, weighted against the prior', () => {
    expect(calibratedPrecision(0.6, undefined)).toBe(0.6);
    expect(calibratedPrecision(0.6, { confirmed: 0, falsePositive: 0 })).toBe(0.6);
    expect(calibratedPrecision(0.6, { confirmed: 10, falsePositive: 0 })).toBe(0.8);
    expect(calibratedPrecision(0.6, { confirmed: 0, falsePositive: 10 })).toBe(0.3);
  });
});

describe('a decision made while an analysis runs', () => {
  const explanation = { summary: 'read' } as unknown as Opportunity['explanation'];
  const read = (opportunities: readonly Opportunity[]): Opportunity[] => opportunities.map((o) => ({ ...o, explanation }));
  const at = '2026-11-26T12:00:00.000Z';
  const decide = (o: Opportunity, status: OpportunityStatus, reason?: string): Opportunity => ({ ...o, status, updated_at: at, before_decision: { at, status: o.status }, ...(reason ? { decision_reason: reason } : {}) });

  it('is judged with the run it was made in: kept, and settled as any other', () => {
    const before = [opp('kept', 2), opp('fixed', 3), opp('no', 2), opp('untouched', 2, 'accepted')];
    const judged = judgeRun(before, [opp('kept', 2), opp('no', 2), opp('untouched', 1), opp('new', 1)], T1);
    // The reading takes minutes; meanwhile one is accepted, one accepted and already fixed in the code, one rejected
    const latest = [decide(before[0]!, 'accepted'), decide(before[1]!, 'accepted'), decide(before[2]!, 'rejected', 'wanted'), before[3]!];
    const settled = settleRun(judged, read(judged.opportunities), latest);
    const now = new Map(settled.opportunities.map((o) => [o.id, o]));
    expect(now.get('kept')).toMatchObject({ status: 'accepted', explanation });
    expect(now.get('kept')?.before_decision).toBeUndefined();
    expect(now.get('no')).toMatchObject({ status: 'rejected', decision_reason: 'wanted', explanation });
    // Judged before the decision it was "no longer detected"; someone had taken it on, so it is a fix
    expect(judged.outcomes.find((o) => o.opportunityId === 'fixed')?.kind).toBe('resolved_untracked');
    expect(now.get('fixed')?.status).toBe('validated');
    expect(settled.outcomes.map((o) => [o.opportunityId, o.kind]).sort()).toEqual([['fixed', 'validated'], ['new', 'new'], ['untouched', 'progress']]);
    expect(now.get('untouched')).toMatchObject({ status: 'accepted', explanation });
    expect(now.get('new')?.explanation).toBe(explanation);
  });

  it('brings back nothing of what the run dropped: what the model wrote is as the run left it', () => {
    const readings = [{ location: 'src/a.ts:1', verdict: 'confirmed' as const, reason: 'It does.' }];
    const before = [{ ...opp('stale', 2), explanation }, { ...opp('part', 2), explanation }];
    const judged = judgeRun(before, [opp('stale', 3), opp('part', 3)], T1);
    expect(judged.opportunities.every((o) => o.explanation === explanation)).toBe(true); // carried, for the run to check
    const left = judged.opportunities.map(({ explanation: _gone, ...o }) => (o.id === 'part' ? { ...o, readings } : o));
    const now = new Map(settleRun(judged, left, [decide(before[0]!, 'accepted'), decide(before[1]!, 'accepted')]).opportunities.map((o) => [o.id, o]));
    expect(now.get('stale')).toMatchObject({ status: 'accepted' });
    expect(now.get('stale')).not.toHaveProperty('explanation');
    expect(now.get('part')).toMatchObject({ status: 'accepted', readings });
    expect(now.get('part')).not.toHaveProperty('explanation');
    // And the readings go on to the next run
    expect(judgeRun([...now.values()], [opp('part', 3)], T1).opportunities.find((o) => o.id === 'part')).toMatchObject({ readings });
  });

  it('changes nothing when there was none: the run stands as it was read', () => {
    const before = [opp('a', 2), opp('b', 2)];
    const judged = judgeRun(before, [opp('a', 2), opp('b', 1)], T1);
    const reading = read(judged.opportunities);
    // The same opportunities, whether they are the very ones or read again from a file
    for (const latest of [before, structuredClone(before)]) expect(settleRun(judged, reading, latest)).toEqual({ opportunities: reading, outcomes: judged.outcomes });
  });
});

describe('several analyses taken together', () => {
  const at = (n: number): string => `2026-12-0${n}T00:00:00.000Z`;
  const step = (n: number, kind: 'validated' | 'progress' | 'grown' | 'recounted' | 'regressed' | 'resolved_untracked' | 'suppressed', before: number, after: number, more: object = {}) => ({ opportunityId: 'o', ruleId: 'r', kind, before, after, at: at(n), ...more });

  it.each([
    ['what left in steps and is gone is as the last one says', [step(1, 'progress', 9, 4), step(2, 'validated', 4, 0, { since: at(1) })], [{ kind: 'validated', before: 9, after: 0, since: at(1), at: at(2) }]],
    ['what was fixed and came back is a regression, whatever its count', [step(1, 'validated', 2, 0), step(2, 'regressed', 0, 5), step(3, 'progress', 5, 3)], [{ kind: 'regressed', before: 2, after: 3 }]],
    ['a count is credited to the code where every step that moved it so was the code', [step(1, 'progress', 9, 7), step(2, 'grown', 7, 8), step(3, 'progress', 8, 3)], [{ kind: 'progress', before: 9, after: 3 }]],
    ['and not where one of them was the rule', [step(1, 'progress', 9, 7), step(2, 'recounted', 7, 3, { cause: 'rule_changed' })], [{ kind: 'recounted', before: 9, after: 3, cause: 'rule_changed' }]],
    ['what a suppression took out is told apart', [step(1, 'progress', 9, 6, { suppressed: 2 }), step(2, 'validated', 6, 0)], [{ kind: 'validated', before: 9, after: 0, suppressed: 2 }]],
    ['what is as it was is left out', [step(1, 'grown', 2, 4), step(2, 'recounted', 4, 2)], []],
  ])('%s', (_, steps, whole) => {
    expect(outcomesTogether(steps)).toEqual(whole.map((o) => expect.objectContaining(o)));
  });

  it('keeps an opportunity seen once as it was seen, and each apart', () => {
    const one = { ...step(1, 'grown', 1, 2), opportunityId: 'p' };
    expect(outcomesTogether([one, step(1, 'progress', 3, 2), step(2, 'progress', 2, 1)])).toEqual([one, expect.objectContaining({ opportunityId: 'o', before: 3, after: 1 })]);
  });
});
