'use client';

/**
 * @module Query state
 *
 * What a page shows (a filter, a search, the item open beside a list) kept in
 * its address: a link to the page opens it as it was, a new tab shows the
 * same thing, and Back returns to what came before.
 */

import { useCallback, useState } from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';

/** The page's own address with some of its query parameters changed; `null` removes one (an empty value is a value: "all"). */
export function useQueryHref(): (changes: Record<string, string | null>) => string {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  return useCallback(
    (changes: Record<string, string | null>) => {
      const next = new URLSearchParams(searchParams?.toString() ?? '');
      for (const [name, value] of Object.entries(changes)) {
        if (value === null) next.delete(name);
        else next.set(name, value);
      }
      const query = next.toString();
      return `${pathname}${query ? `?${query}` : ''}`;
    },
    [pathname, searchParams],
  );
}

/**
 * A value the page changes as the person works (a filter, a search), read from
 * the address and written back to it, in place, as it changes. The value shown
 * is the page's own, so typing never waits on the router; the default is left
 * out of the address. When the address changes from elsewhere (a link in an
 * answer, the palette, Back) while the page is open, the page follows it.
 */
export function useQueryState(name: string, fallback = ''): [string, (value: string) => void] {
  const searchParams = useSearchParams();
  const router = useRouter();
  const href = useQueryHref();
  const asked = searchParams?.get(name) ?? fallback;
  const [value, setValue] = useState(asked);
  // What the address was last seen to say, and what was written from here and is on its way into it
  const [seen, setSeen] = useState(asked);
  const [written, setWritten] = useState<readonly string[]>([]);
  if (asked !== seen) {
    setSeen(asked);
    const arrived = written.lastIndexOf(asked);
    setWritten(written.slice(arrived + 1));
    if (arrived === -1) setValue(asked);
  }
  const set = useCallback(
    (next: string) => {
      setValue(next);
      setWritten((before) => [...before, next]);
      router.replace(href({ [name]: next === fallback ? null : next }), { scroll: false });
    },
    [router, href, name, fallback],
  );
  return [value, set];
}

/**
 * Where a list that is read a page at a time stands. `anew` wraps what
 * changes the filter: asked for something else, it begins at its first page.
 */
export function useListOffset(): { offset: number; setOffset: (offset: number) => void; anew: (set: (value: string) => void) => (value: string) => void } {
  const [offset, setOffset] = useState(0);
  const anew = (set: (value: string) => void) => (value: string) => {
    set(value);
    setOffset(0);
  };
  return { offset, setOffset, anew };
}
