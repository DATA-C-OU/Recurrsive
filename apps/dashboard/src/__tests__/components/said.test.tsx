/**
 * What the product says it did: once, gone after a while unless somebody is
 * at it, and taken back from there or with `u`.
 */

import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SaidBar } from '../../components/said';
import { WithShortcuts } from '../../components/shortcuts-help';
import { say } from '../../lib/said';
import { goTo } from '../navigation';

const bar = () => render(<WithShortcuts><SaidBar /></WithShortcuts>);

describe('SaidBar', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    localStorage.clear();
  });
  afterEach(() => {
    act(() => say(null));
    vi.useRealTimers();
  });

  it('says the latest thing done, for ten seconds nobody is at it', () => {
    bar();
    expect(screen.getByRole('status')).toBeEmptyDOMElement();
    act(() => say({ text: 'Accepted: one.' }));
    act(() => say({ text: 'Accepted: another.' }));
    expect(screen.getByRole('status')).toHaveTextContent('Accepted: another.');
    expect(screen.queryByRole('button', { name: 'Undo' })).not.toBeInTheDocument();
    act(() => void vi.advanceTimersByTime(9_000));
    fireEvent.focusIn(screen.getByRole('button', { name: 'Dismiss' }));
    act(() => void vi.advanceTimersByTime(60_000));
    expect(screen.getByTestId('said')).toBeInTheDocument();
    fireEvent.focusOut(screen.getByRole('button', { name: 'Dismiss' }));
    act(() => void vi.advanceTimersByTime(10_000));
    expect(screen.queryByTestId('said')).not.toBeInTheDocument();
  });

  it('takes it back with `u` or its button, and says what refused it', async () => {
    bar();
    const undo = vi.fn<() => Promise<void>>().mockResolvedValueOnce().mockRejectedValueOnce(new Error('It was analyzed since.'));
    act(() => say({ text: 'Rejected: one.', undo }));
    await act(async () => void fireEvent.keyDown(document.body, { key: 'u' }));
    expect(screen.getByRole('status')).toHaveTextContent('Undone.');
    // Undone, there is nothing left to undo
    await act(async () => void fireEvent.keyDown(document.body, { key: 'u' }));
    expect(undo).toHaveBeenCalledTimes(1);
    act(() => say({ text: 'Rejected: two.', undo }));
    await act(async () => void fireEvent.click(screen.getByRole('button', { name: 'Undo' })));
    expect(screen.getByRole('status')).toHaveTextContent('Not undone: It was analyzed since.');
  });

  it('is gone on another project\'s pages: what it undoes is not there', () => {
    goTo('/projects/one/opportunities');
    const { rerender } = bar();
    act(() => say({ text: 'Accepted: one.', undo: vi.fn() }));
    goTo('/projects/one');
    rerender(<WithShortcuts><SaidBar /></WithShortcuts>);
    expect(screen.getByTestId('said')).toBeInTheDocument();
    goTo('/projects/two');
    rerender(<WithShortcuts><SaidBar /></WithShortcuts>);
    expect(screen.queryByTestId('said')).not.toBeInTheDocument();
  });
});
