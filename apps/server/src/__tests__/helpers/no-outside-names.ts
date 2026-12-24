/**
 * The one answer a name gets in every suite of the server: a suite asks the
 * real DNS nothing, so it says the same with a network and without one.
 * `example.com` and what is under it (kept for examples by RFC 2606) stand
 * at a public address, as an address outside would; this machine is itself;
 * no other name exists.
 */

import { vi } from 'vitest';

const names = vi.hoisted(() => {
  const answer = (host: string): Array<{ address: string; family: number }> => {
    if (/^localhost$/i.test(host)) return [{ address: '127.0.0.1', family: 4 }];
    if (/(^|\.)example\.com$/i.test(host)) return [{ address: '93.184.215.14', family: 4 }];
    throw Object.assign(new Error(`getaddrinfo ENOTFOUND ${host}`), { code: 'ENOTFOUND', syscall: 'getaddrinfo', hostname: host });
  };
  return { answer };
});

vi.mock('node:dns/promises', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  lookup: async (host: string) => names.answer(host),
}));

vi.mock('node:dns', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  lookup: (host: string, _options: unknown, done: (error: Error | null, addresses?: unknown) => void) => {
    try {
      const addresses = names.answer(host);
      done(null, addresses);
    } catch (error) {
      done(error instanceof Error ? error : new Error(String(error)));
    }
  },
}));
