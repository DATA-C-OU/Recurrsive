import type { Metadata } from 'next';
import Link from 'next/link';
import { BookOpen, Code2, Database, Network, Server, Terminal } from 'lucide-react';

export const metadata: Metadata = {
  title: 'Documentation',
  description: 'Get started with Recurrsive, the CLI and API references, self-hosting, and how the analysis works.',
};

const PAGES = [
  { href: '/docs/getting-started', icon: BookOpen, title: 'Getting started', text: 'Your first analysis, decisions, CI gating with SARIF, the server and dashboard, and MCP.' },
  { href: '/docs/cli-reference', icon: Terminal, title: 'CLI reference', text: 'Every command, option and subcommand, generated from the CLI itself.' },
  { href: '/docs/api-reference', icon: Code2, title: 'API reference', text: 'Authentication, roles, errors, real-time events and signed webhooks.' },
  { href: '/docs/deployment', icon: Server, title: 'Deployment', text: 'Docker Compose or EasyPanel, configuration and operations.' },
  { href: '/docs/your-data', icon: Database, title: 'Your data', text: 'Every request that can leave your machine, and everything the server keeps, for how long.' },
  { href: '/docs/architecture', icon: Network, title: 'How it works', text: 'The pipeline from files to verified outcomes, and how confidence and ranking are computed.' },
];

export default function DocsPage() {
  return (
    <div style={{ paddingTop: 'var(--nav-height)' }}>
      <section className="section">
        <div className="container" style={{ maxWidth: 960 }}>
          <h1 style={{ marginBottom: 'var(--space-md)' }}>
            <span className="text-gradient">Documentation</span>
          </h1>
          <p style={{ color: 'var(--text-secondary)', marginBottom: 'var(--space-2xl)', lineHeight: 1.7 }}>
            Everything here describes the product as it is today. What is planned is in the roadmap on GitHub.
          </p>
          <div className="grid-2">
            {PAGES.map((p) => (
              <Link key={p.href} href={p.href} className="glass-card" style={{ padding: 'var(--space-xl)', display: 'block' }}>
                <p.icon size={22} style={{ color: 'var(--text-accent)', marginBottom: 'var(--space-sm)' }} aria-hidden="true" />
                <h2 style={{ fontSize: '1.2rem', marginBottom: 'var(--space-sm)', color: 'var(--text-primary)' }}>{p.title}</h2>
                <p style={{ color: 'var(--text-secondary)', lineHeight: 1.6 }}>{p.text}</p>
              </Link>
            ))}
          </div>
        </div>
      </section>
    </div>
  );
}
