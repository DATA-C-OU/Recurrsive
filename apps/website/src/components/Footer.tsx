import Link from 'next/link';
import Image from 'next/image';
import { ThemeChoice } from './ThemeChoice';

const FOOTER_LINKS = {
  Product: [
    { label: 'What it does', href: '/product' },
    { label: 'Changelog', href: '/changelog' },
    { label: 'Contact', href: '/contact' },
  ],
  Docs: [
    { label: 'Getting started', href: '/docs/getting-started' },
    { label: 'CLI reference', href: '/docs/cli-reference' },
    { label: 'API reference', href: '/docs/api-reference' },
    { label: 'Deployment', href: '/docs/deployment' },
    { label: 'Your data', href: '/docs/your-data' },
    { label: 'How it works', href: '/docs/architecture' },
  ],
  'Open source': [
    { label: 'GitHub', href: 'https://github.com/DATA-C-OU/Recurrsive' },
    { label: 'Apache 2.0 License', href: 'https://github.com/DATA-C-OU/Recurrsive/blob/main/LICENSE' },
  ],
};

export function Footer() {
  return (
    <footer className="site-footer">
      <div className="container">
        <div className="site-footer-columns">
          <div>
            <Link href="/" className="site-name">
              <Image src="/icon.svg" alt="" width={24} height={24} unoptimized />
              Recurrsive
            </Link>
            <p className="site-footer-line">Know what to fix next, and check what a later analysis detects.</p>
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
