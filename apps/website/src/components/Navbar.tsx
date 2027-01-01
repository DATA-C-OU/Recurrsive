'use client';

import Image from 'next/image';
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { Menu, X } from 'lucide-react';
import type { ListedPage } from '@/lib/pages';
import { MARK } from '../../../../packages/brand/mark';
import { SiteSearch } from './SiteSearch';
import { PRODUCT } from '@/lib/product';

/**
 * The bar on every page. What it leads to is given to it by the server: it
 * runs in the browser, and the list of pages knows all the site says.
 */
export function Navbar({ places: pages }: { places: ReadonlyArray<Pick<ListedPage, 'path' | 'title'>> }) {
  const [open, setOpen] = useState(false);
  const pathname = usePathname() ?? '';

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);

  const places = pages.map((p) => (
    <Link
      key={p.path}
      href={p.path}
      className="site-nav-link"
      aria-current={pathname === p.path ? 'page' : pathname.startsWith(`${p.path}/`) ? 'true' : undefined}
      onClick={() => setOpen(false)}
    >
      {p.title}
    </Link>
  ));
  const actions = (
    <>
      <a href={PRODUCT.source} className="btn btn-secondary btn-sm" target="_blank" rel="noopener noreferrer">
        GitHub
      </a>
      <Link href="/docs/getting-started" className="btn btn-primary btn-sm" onClick={() => setOpen(false)}>
        Get started
      </Link>
    </>
  );

  return (
    <header className="site-header">
      <nav className="container site-nav" aria-label="Main navigation">
        <Link href="/" className="site-name">
          <Image src={MARK} alt="" width={28} height={28} unoptimized loading="eager" decoding="sync" />
          <span>{PRODUCT.name}</span>
        </Link>
        <div className="site-nav-places">{places}</div>
        <SiteSearch />
        <div className="site-nav-wide site-nav-actions">{actions}</div>
        <button
          type="button"
          className="site-nav-toggle"
          onClick={() => setOpen((o) => !o)}
          aria-label={open ? 'Close navigation menu' : 'Open navigation menu'}
          aria-controls="mobile-navigation"
          aria-expanded={open}
        >
          {open ? <X size={22} aria-hidden="true" /> : <Menu size={22} aria-hidden="true" />}
        </button>
      </nav>
      {open && (
        <nav id="mobile-navigation" className="site-nav-sheet" aria-label="Mobile navigation">
          {places}
          <div className="site-nav-actions">{actions}</div>
        </nav>
      )}
    </header>
  );
}
