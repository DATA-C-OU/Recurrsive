/**
 * Every page as Markdown (lib/markdown.ts, lib/twins.ts): it says all the
 * page says and leads where the page leads, and every link of the site leads
 * to something that is there.
 */

import { existsSync } from 'node:fs';
import { join } from 'node:path';
import Link from 'next/link';
import { pathToRegexp } from 'next/dist/compiled/path-to-regexp';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import nextConfig, { INSTALLERS } from '../../../next.config';
import { contentsOf, textAddress, toMarkdown } from '@/lib/markdown';
import { generateStaticParams as pictures } from '@/app/preview/[...path]/route';
import { DOCS, markdownPath, PAGES, pageMetadata, previewPath, rulePageOf, shownTitle, WRITTEN } from '@/lib/pages';
import { drawnPage, llmsFullTxt, llmsTxt, twin } from '@/lib/twins';
import { PRODUCT } from '@/lib/product';

const plain = (words: string): string => words.replace(/\s+/g, ' ').trim();
/** Markdown's words without what it writes around them. */
const said = (markdown: string): string => plain(markdown.replace(/\\([\\`*[\]<_|#>+.)-])/g, '$1'));

const drawn = PAGES.map((page) => {
  const dom = document.createElement('div');
  dom.innerHTML = renderToStaticMarkup(drawnPage(page));
  return { ...page, dom, markdown: twin(page.path) ?? '' };
});
/** What only leads elsewhere, what a screen reader is not told, what is written for a machine and the picture for the other theme are no part of what a page says. */
const LEFT_OUT = 'nav, [aria-hidden="true"], [data-about-page], .only-dark, style, script';

describe('a page as Markdown', () => {
  it.each(drawn)('says all that $path says, in its order', ({ dom, markdown }) => {
    const text = said(markdown);
    const walk = document.createTreeWalker(dom, NodeFilter.SHOW_TEXT);
    let from = 0;
    let read = 0;
    for (let node = walk.nextNode(); node; node = walk.nextNode()) {
      const words = plain(node.textContent ?? '');
      if (!words || node.parentElement?.closest(LEFT_OUT)) continue;
      const at = text.indexOf(words, from);
      expect(at, `"${words.slice(0, 120)}" is on the page and not in its Markdown, or not in its place`).toBeGreaterThanOrEqual(0);
      from = at + words.length;
      read += 1;
    }
    expect(read).toBeGreaterThan(5);
  });

  it.each(drawn)('leads where $path leads, to the text of the pages of the site', ({ dom, markdown }) => {
    const links = [...dom.querySelectorAll('a')].filter((a) => !a.closest(LEFT_OUT)).map((a) => a.getAttribute('href') ?? '');
    for (const href of links) expect(markdown).toContain(textAddress(href));
    for (const table of dom.querySelectorAll('table')) expect(markdown).toContain(`| ${[...table.querySelectorAll('th')].map((th) => th.textContent).join(' | ')} |\n| --- |`);
  });

  it('names itself and the page a person reads', () => {
    expect(twin('/docs/limits')).toMatch(new RegExp(`^---\\ntitle: "Limits"\\ndescription: ".+"\\nurl: ${PRODUCT.site}/docs/limits\\n(?:changed: [\\d-]+\\n)?---\\n\\n# Limits\\n`));
    expect(twin('/')).toContain(`url: ${PRODUCT.site}\n`);
    expect(twin('/docs/nothing')).toBeUndefined();
  });

  it('gives a rule as an assistant would write it: its example a diff, with the lines that stay', () => {
    const { path } = rulePageOf('security.sql-built-from-input')!;
    const words = twin(path)!;
    expect(path).toBe('/docs/rules/security/sql-built-from-input');
    expect(words).toContain('### In Python');
    const fence = /### In TypeScript\n[^]*?```\n([^]*?)\n```/.exec(words)![1]!;
    for (const sign of ['-', '+', ' ']) expect(fence.split('\n').some((l) => l.startsWith(sign)), sign).toBe(true);
    expect(fence.split('\n').every((l) => /^[-+ ]/.test(l))).toBe(true);
    expect(twin('/docs/rules/security/no-such-rule')).toBeUndefined();
    expect(WRITTEN.some((p) => p.path === path)).toBe(false);
  });

  it('writes each kind of element as Markdown does', () => {
    expect(toMarkdown(<><h2>A  title</h2><p>One <strong>two</strong> <em>three</em>{' '}
      <code>{'a `b`'}</code> and a*b, snake_case, _x_, [y], &lt;z&gt;</p></>)).toBe('## A title\n\nOne **two** _three_ `` a `b` `` and a\\*b, snake_case, \\_x\\_, \\[y\\], \\<z>\n');
    expect(toMarkdown(<ol><li>One</li><li><p>Two</p><ul><li>Three</li></ul></li></ol>)).toBe('1. One\n\n2. Two\n\n   - Three\n');
    expect(toMarkdown(<table><thead><tr><th>A</th><th>B</th></tr></thead><tbody><tr><td>a | b</td><td><p>c</p><p>d</p></td></tr></tbody></table>)).toBe('| A | B |\n| --- | --- |\n| a \\| b | c<br>d |\n');
    expect(toMarkdown(<pre><code><span>{'if (a) {\n'}</span><span aria-hidden="true">12</span><span>{'  b*c;\n}'}</span></code></pre>)).toBe('```\nif (a) {\n  b*c;\n}\n```\n');
    expect(toMarkdown(<pre>{'```\nx\n```'}</pre>)).toBe('````\n```\nx\n```\n````\n');
    // Elements that touch are set apart by the page's layout; words are never
    expect(toMarkdown(<p><span>High</span><span>security</span></p>)).toBe('High · security\n');
    expect(toMarkdown(<p>in<b>separable</b></p>)).toBe('in**separable**\n');
    // A paragraph that opens as a list or a heading would is still a paragraph
    expect(toMarkdown(<><p>1. one</p><p># two</p><p>- three</p></>)).toBe('1\\. one\n\n\\# two\n\n\\- three\n');
    expect(toMarkdown(<><nav>Elsewhere</nav><Link href="/docs/rules#ai"><h3>Rules</h3></Link><img src="/a.webp" alt="A [picture]" /><img src="/b.webp" alt="" /></>)).toBe(`### Rules\n\n<${PRODUCT.site}/docs/rules.md#ai>\n\n![A \\[picture\\]](${PRODUCT.site}/a.webp)\n`);
  });
});

describe('what an assistant finds first', () => {
  it('lists every page of the site with its Markdown, and nothing that is not there', () => {
    const listed = [...llmsTxt().matchAll(/^- \[.+\]\((.+?)\)/gm)].map((m) => m[1]!).filter((url) => url.endsWith('.md'));
    // The documentation's index is what this list is
    expect(listed.sort()).toEqual(PAGES.filter((p) => p.path !== '/docs').map((p) => `${PRODUCT.site}${markdownPath(p.path)}`).sort());
    expect(llmsTxt()).toMatch(new RegExp(`^# ${PRODUCT.name}\\n\\n> `));
    const all = llmsFullTxt();
    for (const p of PAGES) expect(all).toContain(`url: ${PRODUCT.site}${p.path === '/' ? '' : p.path}\n`);
  });

  it('is told of the Markdown by the page itself, and answered with it at its address or for asking', async () => {
    const rewrites = await nextConfig.rewrites!();
    if (Array.isArray(rewrites)) throw new Error('the rewrites stand before the site\'s files');
    const [index, named, asked] = rewrites.beforeFiles!;
    const to = (rule: { source: string; destination: string } | undefined, path: string): string | null => {
      const match = pathToRegexp(rule!.source, [], { strict: true }).exec(path) as string[] | null;
      return match && rule!.destination.replace(':path', match[1] ?? '');
    };
    expect(to(index, '/index.md')).toBe('/markdown');
    expect(asked!.has).toEqual([{ type: 'header', key: 'accept', value: '.*text/markdown.*' }]);
    for (const page of PAGES) {
      const { path } = page;
      expect(pageMetadata(page).alternates).toEqual({ canonical: path, types: { 'text/markdown': markdownPath(path) } });
      if (path !== '/') expect(to(named, markdownPath(path))).toBe(`/markdown${path}`);
      expect(to(asked, path)?.replace(/\/$/, '')).toBe(`/markdown${path}`.replace(/\/$/, ''));
    }
    // The site's own files are not pages
    for (const path of ['/_next/static/a.js', '/icon.svg', '/llms.txt', '/markdown/docs']) expect(to(asked, path)).toBeNull();
  });
});

describe('what a page says of itself where it is found or sent', () => {
  /** Everything in it that has a type, by its type; what only names another (`@id`) is a reference. */
  const said = (dom: HTMLElement): Map<string, Record<string, unknown>> => {
    const scripts = dom.querySelectorAll('script[type="application/ld+json"]');
    expect(scripts).toHaveLength(1);
    const { '@context': context, '@graph': graph } = JSON.parse(scripts[0]!.textContent) as { '@context': string; '@graph': Array<Record<string, unknown>> };
    expect(context).toBe('https://schema.org');
    return new Map(graph.map((thing) => [String(thing['@type']), thing]));
  };

  it.each(drawn)('$path tells a search engine and an assistant what it is, and where it stands', (page) => {
    const things = said(page.dom);
    const url = `${PRODUCT.site}${page.path === '/' ? '' : page.path}`;
    const about = things.get('TechArticle') ?? things.get('WebPage')!;
    expect(about).toMatchObject({ url, headline: shownTitle(page), description: page.says });
    expect(things.get('SoftwareApplication')).toMatchObject({ name: PRODUCT.name, isAccessibleForFree: true, offers: { price: 0 } });
    const trail = things.get('BreadcrumbList') as { itemListElement: Array<{ position: number; item: string }> } | undefined;
    const steps = trail?.itemListElement.map((step) => step.item) ?? [];
    // Each step of the way is a page of the site, and the last is this one
    expect(steps.filter((step) => !PAGES.some((p) => `${PRODUCT.site}${p.path === '/' ? '' : p.path}` === step))).toEqual([]);
    expect(steps.at(-1)).toBe(page.path === '/' ? undefined : url);
    // An article of the documentation is one that stands in it
    expect(things.has('TechArticle')).toBe(page.path !== '/docs' && steps.includes(`${PRODUCT.site}/docs`));
    // Whatever a page is called, nothing in it ends the element early
    expect(page.dom.querySelector('script[type="application/ld+json"]')!.innerHTML).not.toContain('<');
  });

  it('names a rule\'s problem as the rest of the world does, with its address there', () => {
    const { dom } = drawn.find((p) => p.path === '/docs/rules/security/sql-built-from-input')!;
    expect(said(dom).get('TechArticle')!['about']).toContainEqual({ '@type': 'DefinedTerm', name: 'CWE-89', url: 'https://cwe.mitre.org/data/definitions/89.html' });
  });

  it('is sent with its own title and a picture of its own', () => {
    for (const page of PAGES) {
      const { openGraph, twitter } = pageMetadata(page);
      expect(openGraph).toMatchObject({ title: shownTitle(page), description: page.says, url: page.path, images: [{ url: previewPath(page.path), width: 1200, height: 630 }] });
      expect(twitter).toMatchObject({ card: 'summary_large_image', title: shownTitle(page) });
    }
    // One picture for each page, and each is a file to whatever stands in front of the site (next.config.ts)
    expect(pictures()).toEqual(PAGES.map((p) => ({ path: previewPath(p.path).split('/').slice(2) })));
    expect(new Set(PAGES.map((p) => previewPath(p.path))).size).toBe(PAGES.length);
    expect(PAGES.every((p) => /^\/preview\/.+\.png$/.test(previewPath(p.path)))).toBe(true);
  });
});

describe('the links of the site', () => {
  /** What the site serves beside its pages. */
  const served = (path: string): boolean => ['/llms.txt', '/llms-full.txt', ...INSTALLERS.map((file) => `/${file}`), ...PAGES.map((p) => markdownPath(p.path))].includes(path) || existsSync(join(__dirname, '../../../public', path));
  const parts = new Map(drawn.map((p) => [String(p.path), new Set([...p.dom.querySelectorAll('[id]')].map((e) => e.id))]));

  it.each(drawn)('lead from $path to a page, a part of a page or a file that is there', ({ path, dom }) => {
    for (const a of dom.querySelectorAll('a')) {
      const href = a.getAttribute('href') ?? '';
      if (/^(https?|mailto):/.test(href)) continue;
      const [to = '', part] = href.split('#');
      const page = parts.get(to || path);
      expect(page !== undefined || served(to), `${path} leads to ${href}`).toBe(true);
      if (part) expect(page?.has(part), `${path} leads to ${href}`).toBe(true);
    }
  });

  it('each address of a part is that of one part, and a page of the documentation lists its own', () => {
    for (const { path, dom } of drawn) {
      const ids = [...dom.querySelectorAll('[id]')].map((e) => e.id);
      expect(ids.filter((id, i) => ids.indexOf(id) !== i), path).toEqual([]);
    }
    for (const { path } of [...DOCS, ...PAGES.filter((p) => 'rule' in p)]) {
      const { dom } = drawn.find((p) => p.path === path)!;
      const sections = [...dom.querySelectorAll('.doc-body section[id]')].map((s) => `#${s.id}`);
      expect(sections.length, path).toBeGreaterThan(1);
      expect([...dom.querySelectorAll('.doc-contents a')].map((a) => a.getAttribute('href')), path).toEqual(sections);
    }
    expect(contentsOf(<section id="a"><h2>A <code>b</code></h2><section id="c"><h3>C</h3></section><section><h3>No address</h3></section></section>)).toEqual([
      { id: 'a', title: 'A b', level: 2 }, { id: 'c', title: 'C', level: 3 },
    ]);
  });
});
