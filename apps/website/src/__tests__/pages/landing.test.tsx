import { describe, it, expect, vi } from 'vitest';
import { cleanup, render, within } from '@testing-library/react';
import { afterEach } from 'vitest';
import { ANALYZER_DEFINITIONS } from '#analyzers';
import api from '@/data/api.json';
import commands from '@/data/commands.json';
import mcp from '@/data/mcp.json';

vi.mock('next/link', () => ({
  default: ({ href, children, ...props }: { href: string; children: React.ReactNode; [key: string]: unknown }) => (
    <a href={href} {...props}>{children}</a>
  ),
}));

import HomePage from '@/app/page';
import { PRODUCT } from '@/lib/product';

afterEach(cleanup);

describe('Landing page', () => {
  it('states the product promise in the hero', () => {
    const { container } = render(<HomePage />);
    const h1 = within(container).getAllByRole('heading', { level: 1 })[0]!;
    expect(h1.textContent).toBe('What to fix first in your code, and a check that the fix landed');
  });

  it('says what it costs: free with nothing held back, the model provider measured, and no paid plan today', () => {
    const { container } = render(<HomePage />);
    expect(within(container).getByRole('heading', { level: 2, name: 'Pricing: free, with nothing held back' })).toBeInTheDocument();
    const text = container.textContent ?? '';
    expect(text).toContain('Every feature is open source under the Apache-2.0 license, single sign-on and the audit trail too.');
    expect(text).toContain('There is no paid plan, no hosted service and no support contract today');
    // no price for something that cannot be bought
    expect(text).not.toMatch(/\$\d+\s*(per|\/)\s*(contributor|seat|user|month)/i);
  });

  it('shows the product before it explains it: a real opportunity, its code and why it is first', () => {
    const { container } = render(<HomePage />);
    const shown = within(container).getByRole('article', { name: `An opportunity as ${PRODUCT.name} shows it` });
    expect(shown).toHaveTextContent('Rank 1 of');
    expect(within(shown).getByRole('region', { name: /^Code at / })).toBeInTheDocument();
    const first = within(container).getAllByRole('link')[0]!;
    expect(first).toHaveAttribute('href', '/example');
  });

  it('links to getting started and the source', () => {
    const { container } = render(<HomePage />);
    const hrefs = within(container).getAllByRole('link').map((a) => a.getAttribute('href'));
    expect(hrefs).toContain('/docs/getting-started');
    expect(hrefs).toContain(PRODUCT.source);
  });

  it('quotes the real rule and analyzer counts, and each analyzer’s real rule count', () => {
    const { container } = render(<HomePage />);
    const view = within(container);
    const rules = ANALYZER_DEFINITIONS.reduce((n, a) => n + a.rules.length, 0);
    expect(view.getByRole('heading', { level: 2, name: 'What it looks for' })).toBeInTheDocument();
    expect(container.textContent).toContain(`${rules} rules in ${ANALYZER_DEFINITIONS.length} areas`);
    const areas = within(view.getByRole('list', { name: 'What each analyzer looks for' })).getAllByRole('listitem');
    expect(areas).toHaveLength(ANALYZER_DEFINITIONS.length);
    for (const a of ANALYZER_DEFINITIONS) {
      const area = areas.find((r) => r.textContent?.startsWith(a.name))!;
      expect(area.querySelector('.rule-count'), a.name).toHaveTextContent(String(a.rules.length));
      expect(area.querySelector('p')!.textContent, a.name).toMatch(/\w/);
    }
  });

  it('opens each way in with a line of its own that is there', () => {
    const { container } = render(<HomePage />);
    const lines = [...container.querySelectorAll('.ways code')].map((c) => c.textContent);
    const [command, opens, tool, operation] = lines;
    expect(commands.commands.map((c) => `${PRODUCT.id} ${c.name}`)).toEqual(expect.arrayContaining([command, opens]));
    expect(mcp.tools.map((t) => t.name)).toContain(tool);
    expect(api.areas.flatMap((a) => a.operations.map((o) => `${o.method} ${o.path}`))).toContain(operation);
  });

  /**
   * What explains at length has a page of its own. This one had grown to 1,675
   * words, the most of any tool it is compared with: what is added here takes
   * the place of something.
   */
  it('shows more than it tells', () => {
    const page = render(<HomePage />).container.cloneNode(true) as HTMLElement;
    for (const shown of page.querySelectorAll('pre, code, script, table, .legend, .squares, .terms, .hero-show')) shown.remove();
    const words = page.textContent!.replace(/([a-z.)])([A-Z“])/g, '$1 $2').split(/\s+/).length;
    expect(words).toBeLessThanOrEqual(750);
  });

  it('says what it does not do yet', () => {
    const { container } = render(<HomePage />);
    expect(within(container).getByRole('link', { name: 'what it does not do yet' })).toHaveAttribute('href', '/docs/limits');
    expect(container).toHaveTextContent('No team other than its makers uses it yet');
  });
});
