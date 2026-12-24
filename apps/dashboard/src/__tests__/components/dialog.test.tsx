/**
 * What stands over a page: the focus goes in, stays in and comes back, and
 * Escape or a press outside closes it.
 */

import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { Dialog } from '../../components/dialog';

const inside = (onClose: () => void) => (
  <Dialog label="Two things" onClose={onClose}>
    <button type="button">First</button>
    <button type="button" tabIndex={-1}>Reached by its own keys</button>
    <button type="button">Last</button>
  </Dialog>
);

describe('Dialog', () => {
  it('takes the focus, keeps Tab inside it, and gives the focus back', () => {
    const page = document.createElement('button');
    document.body.append(page);
    page.focus();
    const { unmount } = render(inside(vi.fn()));
    const [first, last] = [screen.getByText('First'), screen.getByText('Last')];
    expect(document.activeElement).toBe(first);
    fireEvent.keyDown(first, { key: 'Tab', shiftKey: true });
    expect(document.activeElement).toBe(last);
    fireEvent.keyDown(last, { key: 'Tab' });
    expect(document.activeElement).toBe(first);
    // Tab between the two is the browser's own
    expect(fireEvent.keyDown(first, { key: 'Tab' })).toBe(true);
    // Lost to the page behind, the focus comes in again
    page.focus();
    fireEvent.keyDown(page, { key: 'Tab' });
    expect(document.activeElement).toBe(first);
    unmount();
    expect(document.activeElement).toBe(page);
    page.remove();
  });

  it('is closed by Escape and by a press outside it, not by one inside', () => {
    const close = vi.fn();
    render(inside(close));
    expect(screen.getByRole('dialog', { name: 'Two things' })).toHaveAttribute('aria-modal', 'true');
    fireEvent.mouseDown(screen.getByText('Last'));
    expect(close).not.toHaveBeenCalled();
    fireEvent.mouseDown(document.body);
    fireEvent.keyDown(document.body, { key: 'Escape' });
    expect(close).toHaveBeenCalledTimes(2);
  });
});
