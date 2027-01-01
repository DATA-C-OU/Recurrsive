/**
 * One page has one name: the bar, the footer, the documentation's menu and
 * the top of a page of the documentation all have it from the list of pages,
 * so whoever presses a name lands where it said. A name is short enough for a
 * line of a menu.
 */

import { describe, expect, it } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import { Footer } from '@/components/Footer';
import { Navbar } from '@/components/Navbar';
import { DOCS, PAGES, PLACES, WRITTEN, pageMetadata, rulePageOf, type RulePage } from '@/lib/pages';
import { twin } from '@/lib/twins';

const named = new Map<string, string>(PAGES.map((p) => [p.path, p.title]));
/** The links of a part of the site that lead to one of its pages. */
const leading = (part: HTMLElement) => within(part).getAllByRole('link').map((a) => [a.getAttribute('href') ?? '', a.textContent?.trim() ?? ''] as const).filter(([href, words]) => named.has(href) && href !== '/' && words !== 'Get started');

describe('what a search result calls a page', () => {
  const shown = (path: string): string => String(pageMetadata(PAGES.find((p) => p.path === path)!).title);
  const rules = PAGES.filter((p): p is RulePage => 'rule' in p);

  it('leads a rule by the name the world gives what it finds, where its own title does not say it', () => {
    expect(shown(rulePageOf('security.sql-built-from-input')!.path)).toBe('SQL injection: SQL built from request input');
    expect(shown(rulePageOf('security.html-injection')!.path)).toBe('Cross-site scripting: HTML injected from dynamic values');
    expect(shown(rulePageOf('architecture.knowledge-concentration')!.path)).toBe('Bus factor: Code only one person changes');
    // A name that is code is written as it is; a title that says the name already stands alone, as a rule
    expect(shown(rulePageOf('ai.llm-call-without-output-cap')!.path)).toBe('max_tokens: LLM calls without an output token limit');
    expect(shown(rulePageOf('dependency.missing-lockfile')!.path)).toBe('Dependencies without a lockfile · Rules');
    expect(shown(rulePageOf('docs.missing-readme')!.path)).toBe('No README at the repository root · Rules');
  });

  it('of every rule: one title each, never led by a name another rule has, nor by an entry of a catalog', () => {
    const titles = rules.map((p) => shown(p.path));
    expect(new Set(titles).size).toBe(rules.length);
    const leads = rules.flatMap((p) => (p.shows ? [p.shows.slice(0, p.shows.indexOf(': ')).toLowerCase()] : []));
    expect(new Set(leads).size).toBe(leads.length);
    expect(leads.filter((lead) => /^cwe-\d+$/.test(lead))).toEqual([]);
    // Most rules have a name of their own to be found by
    expect(leads.length).toBeGreaterThan(rules.length * 0.8);
    for (const p of rules) {
      // The name it leads with is one the page itself gives ("Also called"), and its own title follows it whole
      if (!p.shows) continue;
      const [lead] = p.shows.split(': ');
      expect(p.rule.knownAs.map((k) => k.name.toLowerCase()), p.path).toContain(lead!.toLowerCase());
      expect(p.shows.endsWith(`: ${p.title}`), p.path).toBe(true);
    }
  });

  it('is the same name in the tab, a shared link, the Markdown twin and the list an assistant reads', () => {
    const page = rulePageOf('security.sql-built-from-input')!;
    const metadata = pageMetadata(page);
    expect(metadata.openGraph?.title).toBe('SQL injection: SQL built from request input');
    expect(twin(page.path)).toContain('title: "SQL injection: SQL built from request input"');
    // Its name on the page and in the menus stays its own
    expect(page.title).toBe('SQL built from request input');
  });
});

describe('the names of the pages', () => {
  it('are their own, and fit a line of a menu', () => {
    const titles = WRITTEN.map((p) => p.title);
    expect(new Set(titles).size).toBe(titles.length);
    expect(titles.filter((t) => t.length > 16)).toEqual([]);
  });

  it('are what the bar and the footer call them', () => {
    render(<><Navbar places={PLACES} /><Footer /></>);
    for (const part of [screen.getByRole('banner'), screen.getByRole('contentinfo')]) {
      const links = leading(part);
      expect(links.length).toBeGreaterThan(4);
      for (const [href, words] of links) expect(words, href).toBe(named.get(href));
    }
  });

  it('stand at the top of each page of the documentation', () => {
    for (const { path, title } of DOCS) expect(twin(path), path).toContain(`\n# ${title}\n`);
  });
});
