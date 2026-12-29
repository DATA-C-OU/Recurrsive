'use client';

/**
 * Tabs that are links (`?tab=…`): a tab can be linked to, the back button
 * returns to the previous one, and the page's other query parameters stay.
 * The first tab is the default and has no parameter.
 */

import Link from 'next/link';
import { usePathname, useSearchParams } from 'next/navigation';
import clsx from 'clsx';
import type { ReactNode } from 'react';
import { Embedded, Page } from './page';

export interface TabSpec {
  key: string;
  label: string;
  render: () => ReactNode;
}

export function TabbedPage({ title, subtitle, tabs, label }: { title: string; subtitle?: string; tabs: readonly TabSpec[]; label: string }) {
  const pathname = usePathname();
  const params = useSearchParams();
  const wanted = params.get('tab');
  const current = tabs.find((t) => t.key === wanted) ?? tabs[0]!;

  const hrefOf = (key: string) => {
    const next = new URLSearchParams(params.toString());
    if (key === tabs[0]!.key) next.delete('tab');
    else next.set('tab', key);
    // A tab's own parameters (a search query, a comparison) belong to it
    for (const k of [...next.keys()]) if (k !== 'tab') next.delete(k);
    const qs = next.toString();
    return qs ? `${pathname}?${qs}` : pathname;
  };

  return (
    // Two tabs open at two views of a page are told apart; the first is the page itself
    <Page title={title} tab={current === tabs[0] ? undefined : `${current.label} · ${title}`} subtitle={subtitle}>
      <nav aria-label={label} className="-mt-2 flex gap-1 overflow-x-auto border-b border-line">
        {tabs.map((t) => {
          const active = t.key === current.key;
          return (
            <Link
              key={t.key}
              href={hrefOf(t.key)}
              aria-current={active ? 'page' : undefined}
              className={clsx(
                '-mb-px whitespace-nowrap border-b-2 px-3 py-2 text-sm font-medium transition-colors',
                active ? 'border-brand text-ink' : 'border-transparent text-muted hover:text-ink',
              )}
            >
              {t.label}
            </Link>
          );
        })}
      </nav>
      <Embedded>{current.render()}</Embedded>
    </Page>
  );
}
