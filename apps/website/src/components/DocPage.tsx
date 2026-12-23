import type { ReactNode } from 'react';
import Link from 'next/link';

/** Shared layout for documentation pages: hero, readable column, section headings. */
export function DocPage({ badge, title, intro, children }: { badge: string; title: string; intro: ReactNode; children: ReactNode }) {
  return (
    <div style={{ paddingTop: 'var(--nav-height)' }}>
      <section className="section" style={{ position: 'relative', overflow: 'hidden', paddingBottom: 'var(--space-2xl)' }}>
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

/**
 * A table of the documentation. On a narrow screen each row becomes a block,
 * every value under its column's name (globals.css, `.doc-table`): three
 * columns of sentences on a phone are three threads of single words. The roles
 * are written out because a table laid out as blocks loses its own.
 */
export function Table({ head, rows, label }: { head: string[]; rows: ReactNode[][]; label?: string }) {
  return (
    // A table wider than the screen scrolls; the keyboard reaches it, and a screen reader is told what it holds
    <div role="region" aria-label={label ?? head.join(', ')} tabIndex={0} style={{ overflowX: 'auto' }}>
      <table role="table" className="doc-table">
        <thead role="rowgroup">
          <tr role="row">
            {head.map((h) => <th key={h} role="columnheader" scope="col">{h}</th>)}
          </tr>
        </thead>
        <tbody role="rowgroup">
          {rows.map((r, i) => (
            <tr key={i} role="row">
              {r.map((cell, j) => <td key={j} role="cell" data-label={head[j]}>{cell}</td>)}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
