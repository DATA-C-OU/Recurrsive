/**
 * A link to a place in a page lands there, though the place is drawn after
 * the browser has looked for it, and stays the person's once they act. jsdom
 * lays nothing out, so a change of size is said to the observer by the test.
 */

import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { act, render } from '@testing-library/react';
import { useLands } from '@/hooks/useLands';

const observer = global.ResizeObserver;
let grow: () => void = () => undefined;
const went = vi.fn<(place: string) => void>();

beforeEach(() => {
  went.mockReset();
  global.ResizeObserver = class {
    private on = false;
    constructor(private readonly told: ResizeObserverCallback) { grow = () => { if (this.on) this.told([], this); }; }
    observe() { this.on = true; }
    unobserve() { this.on = false; }
    disconnect() { this.on = false; }
  };
  vi.spyOn(Element.prototype, 'scrollIntoView').mockImplementation(function (this: Element) { went(this.id); });
});
afterEach(() => {
  global.ResizeObserver = observer;
  vi.restoreAllMocks();
  window.location.hash = '';
});

function APage({ isRead }: { isRead: boolean }) {
  useLands();
  return isRead ? <><section id="first" /><section id="push" /></> : null;
}

it('goes to the place once it is drawn, and again as what is above it takes its room', () => {
  window.location.hash = '#push';
  const { rerender } = render(<APage isRead={false} />);
  expect(went).not.toHaveBeenCalled();
  rerender(<APage isRead />);
  act(() => grow());
  act(() => grow());
  expect(went.mock.calls).toEqual([['push'], ['push']]);
});

it('leaves the page where it stands once the person does something, until they ask for a place again', () => {
  window.location.hash = '#push';
  render(<APage isRead />);
  went.mockClear();
  window.dispatchEvent(new Event('wheel'));
  act(() => grow());
  expect(went).not.toHaveBeenCalled();
  window.location.hash = '#first';
  window.dispatchEvent(new Event('hashchange'));
  expect(went).toHaveBeenLastCalledWith('first');
});

it('does nothing for an address that names no place, or none there is', () => {
  render(<APage isRead />);
  act(() => grow());
  window.location.hash = '#%E0%A4%A';
  window.dispatchEvent(new Event('hashchange'));
  expect(went).not.toHaveBeenCalled();
});
