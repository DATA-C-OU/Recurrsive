import { describe, expect, it } from 'vitest';
import { buttonClass } from '../../components/button-class';
import { inputClass } from '../../components/page';

describe('shared dashboard control primitives', () => {
  it('uses one primary brand action across dashboard contexts', () => {
    const primary = buttonClass('primary');
    expect(primary).toContain('bg-brand');
    expect(primary).toContain('text-inverse');
    expect(primary).toContain('hover:bg-brand-hover');
  });

  it('keeps secondary and destructive actions semantically distinct', () => {
    expect(buttonClass('secondary')).toContain('bg-surface');
    expect(buttonClass('secondary')).toContain('border-edge');
    expect(buttonClass('danger')).toContain('hover:bg-danger/10');
    // The brand's color is for the one thing to press; of several to choose from, the chosen one is tinted
    for (const quiet of ['secondary', 'danger'] as const) expect(buttonClass(quiet).split(' ').filter((c) => c.includes('brand') && !c.startsWith('aria-pressed:'))).toEqual([]);
    expect(buttonClass('danger')).toContain('text-danger');
  });

  it('uses the shared focus and brand token for text inputs', () => {
    expect(inputClass).toContain('focus:border-brand');
  });
});
