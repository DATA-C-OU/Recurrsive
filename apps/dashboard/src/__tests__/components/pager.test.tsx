/**
 * Which part of a longer list is shown: the page asked for, whole numbers
 * that are true at every moment, and the way to the rest.
 */

import { describe, it, expect, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { Paged, Pager } from '@/components/pager';

const button = (name: string) => screen.queryByRole('button', { name });

describe('Pager', () => {
  it('says which part is shown, and leads to the next and the one before', () => {
    const go = vi.fn();
    const { rerender } = render(<Pager offset={0} total={1307} size={50} onChange={go} />);
    expect(screen.getByRole('status')).toHaveTextContent('1–50 of 1,307');
    expect(button('Previous')).toBeDisabled();
    fireEvent.click(button('Next')!);
    expect(go).toHaveBeenLastCalledWith(50);
    rerender(<Pager offset={1300} total={1307} size={50} onChange={go} />);
    expect(screen.getByRole('status')).toHaveTextContent('1,301–1,307 of 1,307');
    expect(button('Next')).toBeDisabled();
    fireEvent.click(button('Previous')!);
    expect(go).toHaveBeenLastCalledWith(1250);
  });

  it('while the page asked for is on its way, says so, and never a range past the end', () => {
    // The list still holds the twenty of the page before
    render(<Pager offset={20} total={32} size={20} loading onChange={() => undefined} />);
    expect(screen.getByRole('status')).toHaveTextContent('Loading 21–32 of 32…');
    expect(button('Next')).toBeDisabled();
  });

  it('has no buttons for a list that is all here', () => {
    render(<Pager offset={0} total={12} size={50} onChange={() => undefined} />);
    expect(screen.getByRole('status')).toHaveTextContent('1–12 of 12');
    expect(button('Next')).toBeNull();
  });
});

describe('Paged', () => {
  const list = (n: number) => Array.from({ length: n }, (_, i) => i + 1);
  const paged = (items: number[]) => <Paged items={items} size={3} label="Numbers" back="Newer" on="Older">{(page) => <p data-testid="page">{page.join(' ')}</p>}</Paged>;
  const shown = () => screen.getByTestId('page').textContent;

  it('cuts a list the screen has in full into pages, and stays on its last page when it gets shorter', () => {
    const { rerender } = render(paged(list(8)));
    expect(shown()).toBe('1 2 3');
    fireEvent.click(button('Older')!);
    fireEvent.click(button('Older')!);
    expect(shown()).toBe('7 8');
    expect(screen.getByRole('status')).toHaveTextContent('7–8 of 8');
    rerender(paged(list(5)));
    expect(shown()).toBe('4 5');
    fireEvent.click(button('Newer')!);
    expect(shown()).toBe('1 2 3');
  });

  it('shows a list that fits a page as it is', () => {
    render(paged(list(3)));
    expect(shown()).toBe('1 2 3');
    expect(screen.queryByRole('navigation')).toBeNull();
  });
});
