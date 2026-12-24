import type { ReactNode } from 'react';
import Link from 'next/link';

/** Shared layout for documentation pages: hero, readable column, section headings. */
export function DocPage({ badge, title, intro, children }: { badge: string; title: string; intro: ReactNode; children: ReactNode }) {
  return (
    <div>
      <section className="section-sm" style={{ paddingBottom: 'var(--rc-space-8)' }}>
        <div className="container" style={{ maxWidth: 860 }}>
          <p style={{ marginBottom: 'var(--rc-space-4)' }}>
            <Link href="/docs" style={{ color: 'var(--rc-text-secondary)', textDecoration: 'underline' }}>Docs</Link>
            <span style={{ color: 'var(--rc-text-tertiary)' }}> / </span>
            <span className="badge badge-accent">{badge}</span>
          </p>
          <h1 style={{ marginBottom: 'var(--rc-space-4)' }}>
            {title}
          </h1>
          <div style={{ fontSize: 'clamp(1rem, 2vw, 1.15rem)', color: 'var(--rc-text-secondary)', lineHeight: 1.7 }}>{intro}</div>
        </div>
      </section>
      <section className="section" style={{ paddingTop: 0 }}>
        <div className="container doc-body" style={{ maxWidth: 860, display: 'grid', gap: 'var(--rc-space-8)', lineHeight: 1.75, color: 'var(--rc-text-secondary)' }}>
          {children}
        </div>
      </section>
    </div>
  );
}

export function Section({ id, title, children }: { id?: string; title: string; children: ReactNode }) {
  return (
    <section id={id} style={{ display: 'grid', gap: 'var(--rc-space-4)' }}>
      <h2 style={{ fontSize: '1.5rem', color: 'var(--rc-text-primary)' }}>{title}</h2>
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

/** Characters of a value that fits beside its column's name on a phone. */
const SHORT = 20;

/**
 * A table of the documentation. On a narrow screen each row becomes a block,
 * every value under its column's name (globals.css, `.doc-table`): three
 * columns of sentences on a phone are three threads of single words. The roles
 * are written out because a table laid out as blocks loses its own.
 */
export function Table({ head, rows, label }: { head: string[]; rows: ReactNode[][]; label?: string }) {
  // A column of short values stands beside its name on a narrow screen, and one of sentences under it
  const short = head.map((_, j) => rows.every((r) => (typeof r[j] === 'string' && r[j].length <= SHORT) || typeof r[j] === 'number'));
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
              {r.map((cell, j) => <td key={j} role="cell" data-label={head[j]} className={short[j] ? 'short' : undefined}>{cell}</td>)}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
