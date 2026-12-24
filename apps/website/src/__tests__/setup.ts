import '@testing-library/jest-dom/vitest';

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
