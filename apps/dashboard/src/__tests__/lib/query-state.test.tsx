/**
 * A page's filter and its address: what the person changes is written there,
 * and an address that changes from elsewhere while the page is open (a link
 * in an answer, the palette, Back) changes what the page shows. What was
 * typed is never taken back by the address catching up with it.
 */

import { describe, expect, it } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { useQueryState } from '@/lib/query-state';
import { goTo, nav } from '../navigation';

const PAGE = '/projects/app/findings';

describe('a value kept in the address', () => {
  it('is read from it, and written back to it, the default left out', () => {
    goTo(`${PAGE}?severity=high`);
    const { result } = renderHook(() => useQueryState('severity'));
    expect(result.current[0]).toBe('high');
    act(() => result.current[1]('low'));
    expect(result.current[0]).toBe('low');
    expect(nav.replace).toHaveBeenLastCalledWith(`${PAGE}?severity=low`, { scroll: false });
    act(() => result.current[1](''));
    expect(nav.replace).toHaveBeenLastCalledWith(PAGE, { scroll: false });
  });

  it('follows an address that a link changed while the page is open', () => {
    goTo(PAGE);
    const { result, rerender } = renderHook(() => useQueryState('severity'));
    expect(result.current[0]).toBe('');
    goTo(`${PAGE}?severity=critical`);
    rerender();
    expect(result.current[0]).toBe('critical');
    goTo(PAGE);
    rerender();
    expect(result.current[0]).toBe('');
  });

  it('keeps what is being typed while the address catches up with it', () => {
    goTo(PAGE);
    const { result, rerender } = renderHook(() => useQueryState('q'));
    act(() => result.current[1]('a'));
    act(() => result.current[1]('ab'));
    // The address says the first letter when the second is typed already
    goTo(`${PAGE}?q=a`);
    rerender();
    expect(result.current[0]).toBe('ab');
    goTo(`${PAGE}?q=ab`);
    rerender();
    expect(result.current[0]).toBe('ab');
    // What a link asks for afterwards is followed again, a word typed before included
    goTo(`${PAGE}?q=a`);
    rerender();
    expect(result.current[0]).toBe('a');
  });
});
