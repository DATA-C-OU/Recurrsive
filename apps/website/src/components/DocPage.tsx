import type { ReactNode } from 'react';
import Link from 'next/link';
import { AboutPage } from '@/components/AboutPage';
import { changedOn } from '@/lib/changed';
import { contentsOf } from '@/lib/markdown';
import { amongst, DOC_GROUPS, DOCS, markdownPath, pageAt, partAddress, type ListedPage, type Page } from '@/lib/pages';
import { dated } from '@/lib/results';

/** The documentation's pages by part, the one being read marked; so is the one that lists it, for a page that is listed on another. */
function DocNav({ current }: { current: Page }) {
  const marked = (p: ListedPage) => (p.path === current.path ? 'page' : 'of' in current && p.path === current.of ? true : undefined);
  return DOC_GROUPS.map((group) => (
    <div key={group}>
      <p className="doc-nav-title">{group}</p>
      <ul>
        {DOCS.filter((p) => p.group === group).map((p) => (
          <li key={p.path}><Link href={p.path} aria-current={marked(p)}>{p.title}</Link></li>
        ))}
      </ul>
    </div>
  ));
}

/**
 * The part being read is marked in the page's contents, by the browser and by
 * no script; one that does not follow it marks none. It stands here and not in
 * globals.css because the parser of the build does not know the selector yet
 * and warns of it at every build.
 */
const READING = '.doc-contents ul{scroll-target-group:auto}.doc-contents a:target-current{border-color:var(--rc-brand);color:var(--rc-text-primary)}';

/**
 * A page of the documentation, under the name every menu calls it by. Beside what it says stand the other pages and
 * the parts of this one, which are read from the sections it is made of; the
 * page before and the page after close it. Everything that only leads
 * somewhere is a `nav`, so the page as Markdown (lib/markdown.ts) has what it
 * says and none of what surrounds it.
 */
export function DocPage({ page, intro, children }: { page: Page; intro: ReactNode; children: ReactNode }) {
  const contents = contentsOf(children);
  const changed = changedOn(page.path);
  const beside = amongst(page);
  const at = beside.findIndex((p) => p.path === page.path);
  const before = beside[at - 1];
  const after = beside[at + 1];
  const parts = (
    <ul>
      {contents.map((c) => <li key={c.id} className={c.level > 2 ? 'doc-contents-sub' : undefined}><a href={`#${c.id}`}>{c.title}</a></li>)}
    </ul>
  );
  return (
    <div className="container doc">
      <AboutPage page={page} />
      <nav className="doc-nav" aria-label="Documentation"><DocNav current={page} /></nav>
      <article className="doc-page">
        <nav className="doc-menus" aria-label="Documentation and this page">
          <details name="doc-menu"><summary>Documentation</summary><div className="doc-nav-sheet"><DocNav current={page} /></div></details>
          {contents.length > 1 && <details name="doc-menu"><summary>On this page</summary><div className="doc-nav-sheet doc-contents-list">{parts}</div></details>}
        </nav>
        <header className="doc-head">
          {'of' in page && <nav aria-label="Where this page is listed"><Link href={page.of}>{pageAt(page.of).title}</Link></nav>}
          <h1>{page.title}</h1>
          <div className="doc-intro">{intro}</div>
          <nav aria-label="This page for an assistant"><a href={markdownPath(page.path)}>This page as Markdown, for an assistant</a></nav>
        </header>
        <div className="doc-body">{children}</div>
        {changed && <p className="doc-changed" data-about-page>Last changed <time dateTime={changed}>{dated(changed)}</time></p>}
        <nav className="doc-around" aria-label="Before and after this page">
          {before && <Link href={before.path}><span>Before</span>{before.title}</Link>}
          {after && <Link href={after.path} className="doc-after"><span>Next</span>{after.title}</Link>}
        </nav>
      </article>
      {contents.length > 1 && (
        <nav className="doc-contents doc-contents-list" aria-labelledby="on-this-page">
          <style>{READING}</style>
          <p id="on-this-page" className="doc-nav-title">On this page</p>
          {parts}
        </nav>
      )}
    </div>
  );
}

/** A part of a page, which has its own address and stands in the page's contents. A part of a part is one level down. */
export function Section({ id, title, level = 2, children }: { id?: string; title: string; level?: 2 | 3; children: ReactNode }) {
  const Heading = `h${level}` as const;
  return (
    <section id={id ?? partAddress(title)} className="doc-section">
      <Heading>{title}</Heading>
      {children}
    </section>
  );
}

/** Code to take is called something, which is shown over it with a button that copies it; code that only shows how something reads is not. */
export function Code({ children, label }: { children: string; label?: string }) {
  // Lines to type mean the same wherever they wrap, and on a phone they do; what is set in by spaces keeps its shape and is scrolled
  const isTyped = !/^[ \t]/m.test(children);
  // tabIndex: keyboard users can scroll wide code blocks
  const block = <pre className={`code-block${isTyped ? ' typed' : ''}`} aria-label={label ?? 'Code example'} tabIndex={0}><code>{children}</code></pre>;
  if (!label) return block;
  return (
    <figure className="code-figure">
      <figcaption>{label}</figcaption>
      {/* CopyCode, in the layout, answers it */}
      <button type="button" className="code-copy" aria-label={`Copy: ${label}`} />
      {block}
    </figure>
  );
}

/** Characters of a value that fits beside its column's name on a phone. */
const SHORT = 20;
/** The characters that stand side by side on the narrowest phone, between the columns' own room. */
const FITS = 38;

/**
 * A table of the documentation. On a narrow screen each row becomes a block,
 * every value under its column's name (globals.css, `.doc-table`): three
 * columns of sentences on a phone are three threads of single words. One whose
 * values are short enough to stand side by side there stays a table. The roles
 * are written out because a table laid out as blocks loses its own.
 */
export function Table({ head, rows, label }: { head: string[]; rows: ReactNode[][]; label?: string }) {
  // A column of short values stands beside its name on a narrow screen, and one of sentences under it
  const short = head.map((_, j) => rows.every((r) => (typeof r[j] === 'string' && r[j].length <= SHORT) || typeof r[j] === 'number'));
  // The characters a row takes at its widest, the first column's two words of them: what a phone has room for
  const widest = head.slice(1).reduce((sum, h, j) => sum + [...h.split(' '), ...rows.map((r) => String(r[j + 1]))].reduce((most, text) => Math.max(most, text.length), 0), 14);
  const isNarrow = head.length > 2 && short.slice(1).every(Boolean) && widest <= FITS;
  return (
    // A table wider than the screen scrolls; the keyboard reaches it, and a screen reader is told what it holds (a
    // group: a reference has a hundred of them, and a region is a place it lists)
    <div role="group" aria-label={label ?? head.join(', ')} tabIndex={0} style={{ overflowX: 'auto' }}>
      <table role="table" className={isNarrow ? 'doc-table doc-table-narrow' : 'doc-table'}>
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
