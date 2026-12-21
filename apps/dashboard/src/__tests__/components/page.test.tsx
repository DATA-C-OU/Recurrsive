import { describe, expect, it } from 'vitest';
import { buttonClass } from '../../components/button-class';
import { inputClass } from '../../components/page';

describe('shared dashboard control primitives', () => {
  it('uses one primary brand action across dashboard contexts', () => {
    const primary = buttonClass('primary');
    expect(primary).toContain('bg-accent-purple');
    expect(primary).toContain('text-text-inverse');
    expect(primary).toContain('hover:bg-accent-purple-hover');
  });

  it('keeps secondary and destructive actions semantically distinct', () => {
    expect(buttonClass('secondary')).toContain('bg-card');
    expect(buttonClass('secondary')).toContain('border-border');
    expect(buttonClass('danger')).toContain('bg-state-danger/10');
    expect(buttonClass('danger')).toContain('text-state-danger');
  });

  it('uses the shared focus and brand token for text inputs', () => {
    expect(inputClass).toContain('focus:border-accent-purple/60');
  });
});
