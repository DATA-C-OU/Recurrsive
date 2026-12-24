import { Github, Bug, MessageCircle, ShieldAlert } from 'lucide-react';
import { pageMetadata } from '@/lib/pages';

export const metadata = pageMetadata('/contact');

const REPO = 'https://github.com/DATA-C-OU/Recurrsive';

const channels = [
  {
    icon: Bug,
    title: 'Report a bug or request a feature',
    description: 'Open a GitHub issue. Include the command you ran, the output, and your environment.',
    href: `${REPO}/issues/new/choose`,
    cta: 'Open an issue',
  },
  {
    icon: MessageCircle,
    title: 'Ask a question',
    description: 'Search existing issues first; if nothing matches, open one labeled as a question.',
    href: `${REPO}/issues`,
    cta: 'Browse issues',
  },
  {
    icon: ShieldAlert,
    title: 'Report a security vulnerability',
    description: 'Do not open a public issue. Use GitHub private vulnerability reporting for this repository.',
    href: `${REPO}/security/advisories/new`,
    cta: 'Report privately',
  },
  {
    icon: Github,
    title: 'Contribute',
    description: 'Read the development guide, then open a pull request against the repository.',
    href: REPO,
    cta: 'View repository',
  },
];

export default function ContactPage() {
  return (
    <section className="section">
      <div className="container" style={{ maxWidth: 820, marginInline: 'auto' }}>
        <h1 style={{ marginBottom: 'var(--rc-space-4)' }}>Contact</h1>
        <p className="text-secondary" style={{ marginBottom: 'var(--rc-space-12)' }}>
          Recurrsive is an open-source project in active development. All contact happens on GitHub so that
          nothing you send is lost.
        </p>
        <div style={{ display: 'grid', gap: 'var(--rc-space-6)' }}>
          {channels.map((c) => (
            <a
              key={c.title}
              href={c.href}
              target="_blank"
              rel="noopener noreferrer"
              className="card"
              style={{ display: 'flex', gap: 'var(--rc-space-4)', alignItems: 'flex-start', textDecoration: 'none' }}
            >
              <c.icon size={22} aria-hidden="true" style={{ color: 'var(--rc-brand)', flexShrink: 0, marginTop: 2 }} />
              <div>
                <h2 style={{ fontSize: '1.05rem', marginBottom: 'var(--rc-space-1)' }}>{c.title}</h2>
                <p className="text-secondary" style={{ fontSize: '0.92rem', marginBottom: 'var(--rc-space-2)' }}>
                  {c.description}
                </p>
                <span style={{ color: 'var(--rc-brand)', fontSize: '0.9rem', fontWeight: 600 }}>{c.cta} →</span>
              </div>
            </a>
          ))}
        </div>
      </div>
    </section>
  );
}
