/**
 * Every list is asked the same way: a word, a count that is pressed, the rest
 * in a panel, and what is in force said by name and taken off with a press.
 */

import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { useState } from 'react';
import { bySeverity, countedBy, FilterBar } from '../../components/filter-bar';

const SRC = join(__dirname, '../..');
const files = (dir: string): string[] => readdirSync(dir).flatMap((name) => {
  const path = join(dir, name);
  return name === '__tests__' ? [] : statSync(path).isDirectory() ? files(path) : name.endsWith('.tsx') ? [path] : [];
});

function List({ asked, wait }: { asked: (text: string) => void; wait?: number }) {
  const [search, setSearch] = useState('');
  const [severity, setSeverity] = useState('');
  const [status, setStatus] = useState('open');
  return (
    <FilterBar
      search={{ name: 'Search things', value: search, onChange: (text) => { asked(text); setSearch(text); }, ...(wait ? { wait } : {}) }}
      by={bySeverity(severity, setSeverity, { critical: 1200, low: 3 })}
      more={[{ name: 'Status', value: status, onChange: setStatus, rest: 'open', choices: [{ value: 'open', label: 'Open', count: 3 }, { value: 'closed', label: 'Closed', count: 1 }] }]}
    />
  );
}

describe('a list\'s filter bar', () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); });

  it('says how many there are of each, and shows them when it is pressed', () => {
    render(<List asked={() => undefined} />);
    const severities = within(screen.getByRole('group', { name: 'Severity' }));
    // the severities there are none of are left out
    expect(severities.getAllByRole('button').map((b) => b.textContent)).toEqual(['All 1,203', 'Critical 1,200', 'Low 3']);
    fireEvent.click(severities.getByRole('button', { name: 'Low 3' }));
    expect(severities.getAllByRole('button', { pressed: true }).map((b) => b.textContent)).toEqual(['Low 3']);
  });

  it('says what is in force from the panel, not what is at rest, and takes it off', () => {
    render(<List asked={() => undefined} />);
    expect(screen.queryByRole('group', { name: 'Filters in force' })).toBeNull();
    fireEvent.change(screen.getByLabelText('Status'), { target: { value: 'closed' } });
    expect(screen.getByRole('button', { name: 'Filter 1' })).toBeInTheDocument();
    fireEvent.click(within(screen.getByRole('group', { name: 'Filters in force' })).getByRole('button', { name: 'Status: Closed: take this filter off' }));
    expect(screen.getByLabelText('Status')).toHaveValue('open');
    // all of it is asked for too, and is not what is at rest
    fireEvent.change(screen.getByLabelText('Status'), { target: { value: '' } });
    expect(screen.getByRole('button', { name: 'Status: All: take this filter off' })).toBeInTheDocument();
  });

  it('asks a server once the typing pauses, or at once on Enter; the page itself with each letter', () => {
    const asked = vi.fn();
    const { unmount } = render(<List asked={asked} wait={300} />);
    const box = screen.getByRole('searchbox', { name: 'Search things' });
    for (const text of ['a', 'ab', 'abc ']) fireEvent.change(box, { target: { value: text } });
    expect(asked).not.toHaveBeenCalled();
    act(() => { vi.advanceTimersByTime(300); });
    expect(asked.mock.calls).toEqual([['abc']]);
    // what was typed stays as it was typed
    expect(box).toHaveValue('abc ');
    fireEvent.change(box, { target: { value: 'abcd' } });
    fireEvent.keyDown(box, { key: 'Enter' });
    act(() => { vi.advanceTimersByTime(300); });
    expect(asked.mock.calls).toEqual([['abc'], ['abcd']]);
    unmount();
    asked.mockClear();
    render(<List asked={asked} />);
    for (const text of ['a', 'ab']) fireEvent.change(screen.getByRole('searchbox'), { target: { value: text } });
    expect(asked.mock.calls).toEqual([['a'], ['ab']]);
  });

  it('counts how many there are of each', () => {
    expect(countedBy(['a', 'b', 'a'], (x) => x)).toEqual({ a: 2, b: 1 });
  });
});

describe('the pages', () => {
  it('make no filter of their own: a list one can choose "all" in is asked by the bar', () => {
    /** What offers "all" and filters no list, with why. */
    const OTHERS: ReadonlyArray<{ file: string; why: string }> = [
      { file: 'components/filter-bar.tsx', why: 'the bar itself' },
      { file: 'components/ask/home.tsx', why: 'which project a question is about' },
    ];
    const own = files(SRC).map((path) => relative(SRC, path)).filter((file) => /<option value="">\s*(?:All|Every|Any)/.test(readFileSync(join(SRC, file), 'utf8')) && !OTHERS.some((o) => o.file === file));
    expect(own).toEqual([]);
  });
});
