/**
 * Test setup for the Recurrsive dashboard.
 *
 * Configures jsdom with jest-dom matchers and mocks for
 * browser APIs not available in the test environment.
 */

import './network';
import { beforeEach, vi } from 'vitest';
import '@testing-library/jest-dom/vitest';
import { configure } from '@testing-library/react';

// How long a test waits for what a page shows. Testing Library's own second is
// a limit on the machine, not on the page: a busy CI runner takes longer to
// draw a page that is right. What never appears still fails, a little later
configure({ asyncUtilTimeout: 10_000 });

// ── Mock next/navigation ──────────────────────────────────────────────────────

vi.mock('next/navigation', async () => {
  const { nav } = await import('./navigation');
  return {
    useRouter: () => ({
      push: nav.push,
      replace: nav.replace,
      prefetch: vi.fn(),
      back: vi.fn(),
      forward: vi.fn(),
      refresh: vi.fn(),
    }),
    usePathname: () => nav.pathname,
    useSearchParams: () => nav.search,
    useParams: () => nav.params,
    redirect: (to: string) => {
      throw new Error(`redirect(${to})`);
    },
  };
});

// Every test starts on the workspace's home
beforeEach(async () => {
  const { resetNavigation } = await import('./navigation');
  resetNavigation();
});

// ── Mock next/link ────────────────────────────────────────────────────────────

vi.mock('next/link', () => ({
  default: ({ children, href, ...props }: { children: React.ReactNode; href: string; [key: string]: unknown }) => {
    return <a href={href} {...props}>{children}</a>;
  },
}));

// ── Mock next/image ───────────────────────────────────────────────────────────

vi.mock('next/image', () => ({
  default: (props: Record<string, unknown>) => {
    // eslint-disable-next-line @next/next/no-img-element, jsx-a11y/alt-text
    return <img {...props} />;
  },
}));

// Browser-only mocks; server-side tests (route handlers) run with `@vitest-environment node`.
if (typeof window !== 'undefined') {
  // ── Mock localStorage ─────────────────────────────────────────────────────────

  const localStorageMock = (() => {
    let store: Record<string, string> = {};
    return {
      getItem: (key: string) => store[key] ?? null,
      setItem: (key: string, value: string) => { store[key] = value; },
      removeItem: (key: string) => { delete store[key]; },
      clear: () => { store = {}; },
      get length() { return Object.keys(store).length; },
      key: (index: number) => Object.keys(store)[index] ?? null,
    };
  })();

  Object.defineProperty(window, 'localStorage', { value: localStorageMock });

  // jsdom lays nothing out, so there is nowhere to scroll to
  Element.prototype.scrollIntoView = vi.fn();

  // ── Mock matchMedia ───────────────────────────────────────────────────────────

  Object.defineProperty(window, 'matchMedia', {
    writable: true,
    value: (query: string) => ({
      matches: false,
      media: query,
      onchange: null,
      addListener: vi.fn(),
      removeListener: vi.fn(),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      dispatchEvent: vi.fn(),
    }),
  });

  // ── Mock ResizeObserver ───────────────────────────────────────────────────────

  // Made with `new`, as the browser's is: nothing is laid out, so nothing is ever told
  global.ResizeObserver = class {
    observe(): void {}
    unobserve(): void {}
    disconnect(): void {}
  };

  // ── Mock IntersectionObserver ─────────────────────────────────────────────────

  global.IntersectionObserver = class {
    readonly root = null;
    readonly rootMargin = '';
    readonly scrollMargin = '';
    readonly thresholds = [];
    observe(): void {}
    unobserve(): void {}
    disconnect(): void {}
    takeRecords(): IntersectionObserverEntry[] { return []; }
  };
}

// ── Mock fetch ────────────────────────────────────────────────────────────────

// Every test that exercises a request sets its own response; the default is an empty 200.
global.fetch = vi.fn().mockImplementation(() =>
  Promise.resolve(new Response(JSON.stringify({ data: null }), { status: 200, headers: { 'content-type': 'application/json' } })),
);
