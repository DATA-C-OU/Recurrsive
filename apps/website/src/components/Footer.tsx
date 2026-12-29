import Link from 'next/link';
import Image from 'next/image';
import { DOCS, pageAt, type ListedPage } from '@/lib/pages';
import { REPOSITORY } from '@/lib/site';
import { MARK } from '../../../../packages/brand/mark';
import { ThemeChoice } from './ThemeChoice';

/** Pages by their names, as every menu has them. */
const named = (pages: readonly ListedPage[]) => pages.map((p) => ({ label: p.title, href: p.path }));

const FOOTER_LINKS = {
  Product: named((['/product', '/example', '/compare', '/changelog', '/contact'] as const).map(pageAt)),
  Docs: named(DOCS),
  'Open source': [
    { label: 'GitHub', href: REPOSITORY },
    { label: 'Apache 2.0 License', href: `${REPOSITORY}/blob/main/LICENSE` },
  ],
};

export function Footer() {
  return (
    <footer className="site-footer">
      <div className="container">
        <div className="site-footer-columns">
          <div>
            <Link href="/" className="site-name">
              <Image src={MARK} alt="" width={24} height={24} unoptimized />
              Recurrsive
            </Link>
            <p className="site-footer-line">What to fix first in your code, and a check that the fix landed.</p>
          </div>
          {Object.entries(FOOTER_LINKS).map(([title, links]) => (
            <div key={title}>
              <h2 className="site-footer-title">{title}</h2>
              <ul>
                {links.map((link) => (
                  <li key={link.label}>
                    <Link href={link.href} {...(link.href.startsWith('http') ? { target: '_blank', rel: 'noopener noreferrer' } : {})}>
                      {link.label}
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
        <div className="site-footer-end">
          <p className="site-footer-line">© {new Date().getFullYear()} DATA C. Recurrsive is open source under the Apache License 2.0.</p>
          <ThemeChoice />
        </div>
      </div>
    </footer>
  );
}
