/**
 * An action that cannot be undone takes two presses: the first says what
 * will happen and asks, the second does it. Focus moves to the button that
 * changes nothing, so pressing Enter twice never confirms by accident.
 */

import { describe, it, expect, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { ConfirmButton } from '@/components/confirm-button';

function show(onConfirm: () => void | Promise<void>) {
  return render(
    <ConfirmButton label="Delete webhook https://example.com/hook" consequence="Its events stop being delivered." confirm="Delete webhook" keep="Keep" onConfirm={onConfirm}>
      x
    </ConfirmButton>,
  );
}

describe('ConfirmButton', () => {
  it('does nothing on the first press: it says what will happen and asks', () => {
    const onConfirm = vi.fn();
    show(onConfirm);
    fireEvent.click(screen.getByRole('button', { name: 'Delete webhook https://example.com/hook' }));
    expect(onConfirm).not.toHaveBeenCalled();
    expect(screen.getByText('Its events stop being delivered.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Delete webhook' })).toBeInTheDocument();
    // Focus is on the button that changes nothing
    expect(screen.getByRole('button', { name: 'Keep' })).toHaveFocus();
  });

  it('keeping changes nothing and returns focus to where it was', () => {
    const onConfirm = vi.fn();
    show(onConfirm);
    fireEvent.click(screen.getByRole('button', { name: 'Delete webhook https://example.com/hook' }));
    fireEvent.click(screen.getByRole('button', { name: 'Keep' }));
    expect(onConfirm).not.toHaveBeenCalled();
    expect(screen.queryByText('Its events stop being delivered.')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Delete webhook https://example.com/hook' })).toHaveFocus();
  });

  it('the second press does it, once, and cannot be pressed again while it runs', async () => {
    let finish: () => void = () => {};
    const onConfirm = vi.fn(() => new Promise<void>((resolve) => { finish = resolve; }));
    show(onConfirm);
    fireEvent.click(screen.getByRole('button', { name: 'Delete webhook https://example.com/hook' }));
    const confirm = screen.getByRole('button', { name: 'Delete webhook' });
    fireEvent.click(confirm);
    expect(confirm).toBeDisabled();
    fireEvent.click(confirm);
    expect(onConfirm).toHaveBeenCalledTimes(1);
    finish();
    await waitFor(() => expect(screen.getByRole('button', { name: 'Delete webhook https://example.com/hook' })).toBeInTheDocument());
  });
});
