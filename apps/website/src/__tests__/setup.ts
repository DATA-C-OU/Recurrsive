import '@testing-library/jest-dom/vitest';
import { vi } from 'vitest';

// The pages are drawn outside the application here: what a component asks of it is where it is, and to go elsewhere
vi.mock('next/navigation', () => ({ usePathname: () => null, useRouter: () => ({ push: () => undefined }) }));

// A test that draws what a browser never sees runs in Node, where there is no page to complete
if (typeof document !== 'undefined') {
  // jsdom lays nothing out: there is nothing to scroll to, and a dialog only says whether it is open
  Element.prototype.scrollIntoView = () => undefined;
  HTMLDialogElement.prototype.showModal = function showModal() { this.open = true; };
  HTMLDialogElement.prototype.close = function close() { this.open = false; this.dispatchEvent(new Event('close')); };

  // jsdom has no matchMedia; the pages ask it what the device prefers
  Object.defineProperty(window, 'matchMedia', {
    writable: true,
    value: (query: string): Pick<MediaQueryList, 'matches' | 'media' | 'addEventListener' | 'removeEventListener'> => ({
      matches: false,
      media: query,
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
    }),
  });
}
