/**
 * The changes findings ask for, each once: a command made of what every
 * finding adds to it, and nothing a shell would read as more than a word.
 */

import { describe, expect, it } from 'vitest';
import type { Finding, FixStep } from '@recurrsive/core';
import { stepIsFor, stepsOf } from '../cases.js';

let n = 0;
const finding = (...steps: unknown[]): Finding => ({
  id: `f${n++}`, analyzer_id: 'a', title: 't', description: 'd', severity: 'high', category: 'security', evidence: [], locations: [], confidence: 1, tags: [], metadata: { steps }, created_at: '2026-12-01T00:00:00.000Z',
});
const update = (name: string, over: Partial<FixStep> = {}): FixStep => ({ key: 'refresh', says: 'Take each to its fixed version.', about: [name], run: { command: 'npm update', with: [name], dir: 'web' }, ...over });
const upgrade = (name: string, about: string): FixStep => ({ key: `upgrade:${name}`, says: `Upgrade \`${name}\`.`, about: [about] });

describe('the changes that settle findings', () => {
  it('are each said once, a command with what every finding adds', () => {
    const steps = stepsOf([finding(update('a'), upgrade('kit', 'a')), finding(update('b')), finding(upgrade('kit', 'c')), finding(update('b')), finding()]);
    expect(steps).toEqual([
      // Two versions of `b` are two findings and one word
      { says: 'Take each to its fixed version.', run: { command: 'npm update a b', dir: 'web' }, about: ['a', 'b'], finding_count: 3, severity: 'high' },
      { says: 'Upgrade `kit`.', run: null, about: ['a', 'c'], finding_count: 2, severity: 'high' },
    ]);
  });

  it('come in the order of what they take away: the severity of their findings, summed as the ranking sums it', () => {
    const of = (severity: Finding['severity'], ...steps: FixStep[]): Finding => ({ ...finding(...steps), severity });
    const steps = stepsOf([
      ...['a', 'b', 'c'].map((name) => of('medium', upgrade('wide', name))), of('critical', upgrade('grave', 'd')), of('low', upgrade('grave', 'e')), ...['f', 'g'].map((name) => of('medium', upgrade('few', name))),
    ]);
    expect(steps.map((s) => [s.says, s.finding_count, s.severity])).toEqual([['Upgrade `grave`.', 2, 'critical'], ['Upgrade `wide`.', 3, 'medium'], ['Upgrade `few`.', 2, 'medium']]);
  });

  it('are said of one finding only when a command makes them: by hand, the finding says it itself', () => {
    expect(stepsOf([finding(update('a')), finding(upgrade('kit', 'b'))]).map((s) => s.says)).toEqual(['Take each to its fixed version.']);
  });

  it('put an option before each name, and what follows the command at its end', () => {
    const go = (name: string): FixStep => update(name, { run: { command: 'go mod edit', option: '-require', with: [`${name}@v1.0.0`], then: 'go mod tidy', dir: '' } });
    expect(stepsOf([finding(go('a.com/x')), finding(go('b.com/y')), finding(go('a.com/x'))])[0]!.run!.command).toBe('go mod edit -require a.com/x@v1.0.0 -require b.com/y@v1.0.0 && go mod tidy');
  });

  it('are never made of a name that a shell would read as more than a word, or as an option', () => {
    for (const name of ['a; rm -rf ~', '$(id)', 'a`id`', 'a b', 'a|b', "a'b", 'a\nb', '-g', '~/x', '../../x', 'a*', '']) {
      expect(stepsOf([finding(update(name))]), JSON.stringify(name)).toEqual([]);
    }
    expect(stepsOf([finding(update('@scope/a.b-c_d'))])).toHaveLength(1);
  });

  it('are none for findings that carry none, or something else under the name', () => {
    expect(stepsOf([finding(), { ...finding(), metadata: undefined }, { ...finding(), metadata: { steps: 'x' } }, finding({ key: 'k' })])).toEqual([]);
  });

  it('say how many findings they are for, and what they change where no command names it', () => {
    const step = (finding_count: number, about: string[], run: { command: string; dir: string } | null = null) => ({ says: '', run, about, finding_count, severity: 'high' as const });
    expect(stepIsFor(step(2, ['a', 'b']), 70)).toBe('For 2 of the 70 findings, up to high: `a` and `b`.');
    expect(stepIsFor(step(7, ['a', 'b', 'c', 'd', 'e', 'f', 'g']), 7)).toBe('For all 7 findings, up to high: `a`, `b`, `c`, `d`, `e` and 2 more.');
    expect(stepIsFor(step(2, ['a'], { command: 'x', dir: '' }), 2)).toBe('For both findings, up to high.');
    expect(stepIsFor(step(1, ['a'], { command: 'x', dir: '' }), 1)).toBe('');
  });
});
