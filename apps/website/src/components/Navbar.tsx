'use client';

import Image from 'next/image';
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { Menu, X } from 'lucide-react';
import { SiteSearch } from './SiteSearch';

const REPOSITORY = 'https://github.com/DATA-C-OU/Recurrsive';

/** The site's places, one press each: nothing is behind a menu that opens on hover. */
const PLACES = [
  { label: 'Product', href: '/product' },
  { label: 'Example', href: '/example' },
  { label: 'Docs', href: '/docs' },
  { label: 'Changelog', href: '/changelog' },
  { label: 'Contact', href: '/contact' },
];

export function Navbar() {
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

  const places = PLACES.map((p) => (
    <Link
      key={p.href}
      href={p.href}
      className="site-nav-link"
      aria-current={pathname === p.href ? 'page' : pathname.startsWith(`${p.href}/`) ? 'true' : undefined}
      onClick={() => setOpen(false)}
    >
      {p.label}
    </Link>
  ));
  const actions = (
    <>
      <a href={REPOSITORY} className="btn btn-secondary btn-sm" target="_blank" rel="noopener noreferrer">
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
          {/* The product's mark: app/icon.svg, the same drawing the dashboard shows */}
          <Image src="/icon.svg" alt="" width={28} height={28} unoptimized />
          <span>Recurrsive</span>
        </Link>
        <div className="site-nav-wide">{places}</div>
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
