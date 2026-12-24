import { describe, it, expect, vi } from 'vitest';
import { cleanup, render, within } from '@testing-library/react';
import { afterEach } from 'vitest';
import { ANALYZER_DEFINITIONS } from '@recurrsive/analyzers';

vi.mock('next/link', () => ({
  default: ({ href, children, ...props }: { href: string; children: React.ReactNode; [key: string]: unknown }) => (
    <a href={href} {...props}>{children}</a>
  ),
}));

import HomePage from '@/app/page';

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
    const shown = within(container).getByRole('article', { name: 'An opportunity as Recurrsive shows it' });
    expect(shown).toHaveTextContent('Rank 1 of');
    expect(within(shown).getByRole('region', { name: /^Code at / })).toBeInTheDocument();
    const first = within(container).getAllByRole('link')[0]!;
    expect(first).toHaveAttribute('href', '/example');
  });

  it('links to getting started and the source', () => {
    const { container } = render(<HomePage />);
    const hrefs = within(container).getAllByRole('link').map((a) => a.getAttribute('href'));
    expect(hrefs).toContain('/docs/getting-started');
    expect(hrefs).toContain('https://github.com/DATA-C-OU/Recurrsive');
  });

  it('quotes the real rule and analyzer counts, and each analyzer’s real rule count', () => {
    const { container } = render(<HomePage />);
    const view = within(container);
    const rules = ANALYZER_DEFINITIONS.reduce((n, a) => n + a.rules.length, 0);
    expect(view.getByRole('heading', { level: 2, name: 'What it looks for' })).toBeInTheDocument();
    expect(container.textContent).toContain(`${rules} rules in ${ANALYZER_DEFINITIONS.length} analyzers read the code`);
    const rows = within(view.getByRole('group', { name: 'What each analyzer looks for' })).getAllByRole('row');
    for (const a of ANALYZER_DEFINITIONS) {
      const row = rows.find((r) => r.textContent?.startsWith(a.name));
      expect(within(row!).getAllByRole('cell')[1], a.name).toHaveTextContent(String(a.rules.length));
      expect(within(row!).getAllByRole('cell')[2]!.textContent, a.name).not.toBe('');
    }
  });

  it('says what it does not do yet', () => {
    const { container } = render(<HomePage />);
    expect(within(container).getByRole('link', { name: 'What it does not do yet' })).toHaveAttribute('href', '/docs/limits');
    expect(container).toHaveTextContent('No team other than its makers uses it yet.');
  });
});
