import type { Metadata } from 'next';
import Link from 'next/link';
import { BookOpen, CircleSlash, Code2, Database, ListChecks, Network, Server, Terminal, type LucideIcon } from 'lucide-react';
import { DOCS } from '@/lib/pages';

export const metadata: Metadata = {
  title: 'Documentation',
  description: 'Get started with Recurrsive, the CLI and API references, self-hosting, and how the analysis works.',
};

const ICON: Readonly<Record<string, LucideIcon>> = {
  '/docs/getting-started': BookOpen, '/docs/rules': ListChecks, '/docs/cli-reference': Terminal, '/docs/api-reference': Code2,
  '/docs/deployment': Server, '/docs/your-data': Database, '/docs/architecture': Network, '/docs/limits': CircleSlash,
};

export default function DocsPage() {
  return (
    <div>
      <section className="section-sm">
        <div className="container" style={{ maxWidth: 960 }}>
          <h1 style={{ marginBottom: 'var(--rc-space-4)' }}>
            Documentation
          </h1>
          <p style={{ color: 'var(--rc-text-secondary)', marginBottom: 'var(--rc-space-12)', lineHeight: 1.7 }}>
            Everything here describes the product as it is today. What is planned is in the roadmap on GitHub.
          </p>
          <div className="grid-2">
            {DOCS.map((p) => {
              const Icon = ICON[p.path] ?? BookOpen;
              return (
                <Link key={p.path} href={p.path} className="card" style={{ padding: 'var(--rc-space-6)', display: 'block' }}>
                  <Icon size={22} style={{ color: 'var(--rc-brand)', marginBottom: 'var(--rc-space-2)' }} aria-hidden="true" />
                  <h2 style={{ fontSize: '1.15rem', marginBottom: 'var(--rc-space-2)', color: 'var(--rc-text-primary)' }}>{p.title}</h2>
                  <p style={{ color: 'var(--rc-text-secondary)', lineHeight: 1.6 }}>{p.says}</p>
                </Link>
              );
            })}
          </div>
        </div>
      </section>
    </div>
  );
}
