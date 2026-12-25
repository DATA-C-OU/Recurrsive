/**
 * Single keys: what a page says its keys do is what they do and what `?`
 * lists; none acts while a person types, with a modifier, or under what is
 * open over the page; and a person turns them off.
 */

import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { useLayoutEffect, useState } from 'react';
import { WithActions } from '../../components/with-actions';
import { useActions } from '../../hooks/useActions';

const pressed = vi.fn();

function APage() {
  const [times, setTimes] = useState(0);
  useActions('page', 'This page', [{ key: 'j', says: 'Count', run: () => { pressed(times); setTimes(times + 1); } }]);
  return (
    <>
      <input aria-label="Text" />
      <input type="checkbox" aria-label="Tick" />
    </>
  );
}

const page = () => render(<WithActions><APage /></WithActions>);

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

  it('answers from the moment the page is drawn', () => {
    const atOnce = vi.fn();
    // Runs as this is put on the page: nobody can press sooner
    const Shown = () => {
      useActions('page', 'This page', [{ key: 'j', says: 'Count', run: atOnce }]);
      useLayoutEffect(() => { fireEvent.keyDown(document.body, { key: 'j' }); }, []);
      return null;
    };
    const { rerender } = render(<WithActions>{null}</WithActions>);
    rerender(<WithActions><Shown /></WithActions>);
    expect(atOnce).toHaveBeenCalledOnce();
  });

  it('lists them with `?`, the page\'s own first, and nothing acts under the list', () => {
    page();
    fireEvent.keyDown(document.body, { key: '?' });
    const list = screen.getByRole('dialog', { name: 'Keyboard shortcuts' });
    expect(within(list).getAllByRole('heading', { level: 3 }).map((h) => h.textContent)).toEqual(['This page', 'Anywhere']);
    expect(within(list).getAllByRole('term').map((t) => t.textContent)).toEqual(['Count', 'Search, go to a page, or do something (or Ctrl K)', 'List the keyboard shortcuts']);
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
    const Open = () => { useActions('open', 'This one', [{ key: 'a', says: 'Accept it', run: open }, { key: 'f', says: 'Fix it', run: open }]); return null; };
    const Selected = () => { useActions('selected', '3 selected', [{ key: 'a', says: 'Accept 3', run: selected }]); return null; };
    const drawn = (key: string) => <WithActions><Selected /><Open key={key} /></WithActions>;
    const { rerender } = render(drawn('one'));
    rerender(drawn('another'));
    fireEvent.keyDown(document.body, { key: 'a' });
    expect([open.mock.calls.length, selected.mock.calls.length]).toEqual([0, 1]);
    // The list says what a key does: the one that would not is not in it
    fireEvent.keyDown(document.body, { key: '?' });
    expect(screen.getAllByRole('term').map((t) => t.textContent)).toEqual(['Accept 3', 'Fix it', 'Search, go to a page, or do something (or Ctrl K)', 'List the keyboard shortcuts']);
  });

  it('held, a key acts once, unless it is one to go on with', () => {
    const [once, on] = [vi.fn(), vi.fn()];
    const Held = () => { useActions('page', 'This page', [{ key: 'a', says: 'Accept', run: once }, { key: 'j', says: 'Next', repeats: true, run: on }]); return null; };
    render(<WithActions><Held /></WithActions>);
    for (const repeat of [false, true, true]) for (const key of ['a', 'j']) fireEvent.keyDown(document.body, { key, repeat });
    expect([once.mock.calls.length, on.mock.calls.length]).toEqual([1, 3]);
  });

  it('a page that is gone takes its keys with it', () => {
    const { rerender } = page();
    rerender(<WithActions><p>Another page</p></WithActions>);
    fireEvent.keyDown(document.body, { key: 'j' });
    expect(pressed).not.toHaveBeenCalled();
  });
});
