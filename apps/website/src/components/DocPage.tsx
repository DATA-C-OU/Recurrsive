import type { ReactNode } from 'react';
import Link from 'next/link';

/** Shared layout for documentation pages: hero, readable column, section headings. */
export function DocPage({ badge, title, intro, children }: { badge: string; title: string; intro: ReactNode; children: ReactNode }) {
  return (
    <div style={{ paddingTop: 'var(--nav-height)' }}>
      <section className="section" style={{ position: 'relative', overflow: 'hidden', paddingBottom: 'var(--space-2xl)' }}>
        <div className="glow-orb glow-blue" style={{ width: 500, height: 500, top: -200, right: '10%' }} />
        <div className="container" style={{ position: 'relative', zIndex: 1, maxWidth: 860 }}>
          <p style={{ marginBottom: 'var(--space-md)' }}>
            <Link href="/docs" style={{ color: 'var(--text-secondary)', textDecoration: 'underline' }}>Docs</Link>
            <span style={{ color: 'var(--text-tertiary)' }}> / </span>
            <span className="badge badge-accent">{badge}</span>
          </p>
          <h1 style={{ marginBottom: 'var(--space-md)' }}>
            <span className="text-gradient">{title}</span>
          </h1>
          <div style={{ fontSize: 'clamp(1rem, 2vw, 1.15rem)', color: 'var(--text-secondary)', lineHeight: 1.7 }}>{intro}</div>
        </div>
      </section>
      <section className="section" style={{ paddingTop: 0 }}>
        <div className="container doc-body" style={{ maxWidth: 860, display: 'grid', gap: 'var(--space-xl)', lineHeight: 1.75, color: 'var(--text-secondary)' }}>
          {children}
        </div>
      </section>
    </div>
  );
}

export function Section({ id, title, children }: { id?: string; title: string; children: ReactNode }) {
  return (
    <section id={id} style={{ display: 'grid', gap: 'var(--space-md)' }}>
      <h2 style={{ fontSize: '1.5rem', color: 'var(--text-primary)' }}>{title}</h2>
      {children}
    </section>
  );
}

export function Code({ children, label }: { children: string; label?: string }) {
  return (
    // tabIndex: keyboard users can scroll wide code blocks
    <pre className="code-block" aria-label={label ?? 'Code example'} tabIndex={0} style={{ overflowX: 'auto', maxWidth: '100%' }}>
      <code>{children}</code>
    </pre>
  );
}

export function Table({ head, rows, label }: { head: string[]; rows: ReactNode[][]; label?: string }) {
  return (
    // A table wider than the screen scrolls; the keyboard reaches it, and a screen reader is told what it holds
    <div role="region" aria-label={label ?? head.join(', ')} tabIndex={0} style={{ overflowX: 'auto' }}>
      <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.92rem' }}>
        <thead>
          <tr>
            {head.map((h) => (
              <th key={h} scope="col" style={{ textAlign: 'left', padding: '8px 10px', borderBottom: '1px solid var(--border)', color: 'var(--text-primary)' }}>{h}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={i}>
              {r.map((cell, j) => (
                <td key={j} style={{ padding: '8px 10px', borderBottom: '1px solid var(--border)', verticalAlign: 'top' }}>{cell}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
