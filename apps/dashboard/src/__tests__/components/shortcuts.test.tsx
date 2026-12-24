/**
 * Single keys: what a page says its keys do is what they do and what `?`
 * lists; none acts while a person types, with a modifier, or under what is
 * open over the page; and a person turns them off.
 */

import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { useState } from 'react';
import { WithShortcuts } from '../../components/shortcuts-help';
import { useShortcuts } from '../../lib/shortcuts';

const pressed = vi.fn();

function APage() {
  const [times, setTimes] = useState(0);
  useShortcuts('page', 'This page', [{ key: 'j', says: 'Count', run: () => { pressed(times); setTimes(times + 1); } }]);
  return (
    <>
      <input aria-label="Text" />
      <input type="checkbox" aria-label="Tick" />
    </>
  );
}

const page = () => render(<WithShortcuts><APage /></WithShortcuts>);

describe('Keyboard shortcuts', () => {
  beforeEach(() => {
    pressed.mockReset();
    localStorage.clear();
  });

  it('runs what the page says now, wherever the focus is but in text', () => {
    page();
    fireEvent.keyDown(document.body, { key: 'j' });
    fireEvent.keyDown(screen.getByLabelText('Tick'), { key: 'j' });
    expect(pressed.mock.calls).toEqual([[0], [1]]);
    fireEvent.keyDown(screen.getByLabelText('Text'), { key: 'j' });
    for (const held of ['ctrlKey', 'metaKey', 'altKey']) fireEvent.keyDown(document.body, { key: 'j', [held]: true });
    expect(pressed).toHaveBeenCalledTimes(2);
  });

  it('lists them with `?`, the page\'s own first, and nothing acts under the list', () => {
    page();
    fireEvent.keyDown(document.body, { key: '?' });
    const list = screen.getByRole('dialog', { name: 'Keyboard shortcuts' });
    expect(within(list).getAllByRole('heading', { level: 3 }).map((h) => h.textContent)).toEqual(['This page', 'Anywhere']);
    expect(within(list).getAllByRole('term').map((t) => t.textContent)).toEqual(['Count', 'List these keys']);
    fireEvent.keyDown(document.body, { key: 'j' });
    expect(pressed).not.toHaveBeenCalled();
    fireEvent.keyDown(document.body, { key: 'Escape' });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('turned off, a key does nothing until they are on again, and this browser keeps it', () => {
    const { unmount } = page();
    fireEvent.keyDown(document.body, { key: '?' });
    fireEvent.click(screen.getByRole('switch', { name: 'Use keyboard shortcuts' }));
    expect(screen.getByText(/They are off in this browser/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    fireEvent.keyDown(document.body, { key: 'j' });
    fireEvent.keyDown(document.body, { key: '?' });
    expect(pressed).not.toHaveBeenCalled();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    unmount();
    page();
    fireEvent.keyDown(document.body, { key: 'j' });
    expect(pressed).not.toHaveBeenCalled();
  });

  it('where two say one key, the narrower has it, whichever was drawn first', () => {
    const [open, selected] = [vi.fn(), vi.fn()];
    const Open = () => { useShortcuts('open', 'This one', [{ key: 'a', says: 'Accept it', run: open }, { key: 'f', says: 'Fix it', run: open }]); return null; };
    const Selected = () => { useShortcuts('selected', '3 selected', [{ key: 'a', says: 'Accept 3', run: selected }]); return null; };
    const drawn = (key: string) => <WithShortcuts><Selected /><Open key={key} /></WithShortcuts>;
    const { rerender } = render(drawn('one'));
    rerender(drawn('another'));
    fireEvent.keyDown(document.body, { key: 'a' });
    expect([open.mock.calls.length, selected.mock.calls.length]).toEqual([0, 1]);
    // The list says what a key does: the one that would not is not in it
    fireEvent.keyDown(document.body, { key: '?' });
    expect(screen.getAllByRole('term').map((t) => t.textContent)).toEqual(['Accept 3', 'Fix it', 'List these keys']);
  });

  it('a page that is gone takes its keys with it', () => {
    const { rerender } = page();
    rerender(<WithShortcuts><p>Another page</p></WithShortcuts>);
    fireEvent.keyDown(document.body, { key: 'j' });
    expect(pressed).not.toHaveBeenCalled();
  });
});
