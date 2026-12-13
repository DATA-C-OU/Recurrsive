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
    expect(h1.textContent).toMatch(/Know what to fix next/);
    expect(h1.textContent).toMatch(/check what the next analysis detects/);
  });

  it('says what it costs: free and Apache-2.0 with nothing held back, the model provider measured, and no paid plan today', () => {
    const { container } = render(<HomePage />);
    const view = within(container);
    expect(view.getByRole('heading', { level: 2, name: 'Open source, with nothing held back' })).toBeInTheDocument();
    const text = container.textContent ?? '';
    expect(text).toContain('Nothing is held back for a paid plan.');
    expect(text).toContain('SAML SSO and the audit trail included, are Apache-2.0');
    expect(text).toContain('There is no hosted service and no support contract yet.');
    // no price for something that cannot be bought
    expect(text).not.toMatch(/\$\d+\s*(per|\/)\s*(contributor|seat|user|month)/i);
  });

  it('links to getting started and the source', () => {
    const { container } = render(<HomePage />);
    const hrefs = within(container).getAllByRole('link').map((a) => a.getAttribute('href'));
    expect(hrefs).toContain('/docs/getting-started');
    expect(hrefs).toContain('https://github.com/DATA-C-OU/Recurrsive');
  });

  it('quotes the real rule and analyzer counts, and each analyzer’s real rule count', () => {
    const { container } = render(<HomePage />);
    const text = container.textContent ?? '';
    const rules = ANALYZER_DEFINITIONS.reduce((n, a) => n + a.rules.length, 0);
    expect(text).toMatch(new RegExp(`(?<![0-9])${rules}\\s*evidence-based rules in ${ANALYZER_DEFINITIONS.length} analyzers`));
    expect(text).toContain(`${rules} rules, each with its precision and basis`);
    const view = within(container);
    const cards = view.getAllByRole('heading', { level: 3 }).map((h) => h.textContent);
    for (const a of ANALYZER_DEFINITIONS) {
      const label = a.name === 'AI Systems' ? 'AI systems' : a.name === 'API Contracts' ? 'API contracts' : a.name;
      expect(cards, a.name).toContain(label);
      const card = view.getByRole('heading', { level: 3, name: label }).parentElement!;
      expect(card.textContent, a.name).toContain(`${a.rules.length} ${a.rules.length === 1 ? 'rule' : 'rules'}`);
    }
  });

  it('says what it does not do yet', () => {
    const { container } = render(<HomePage />);
    expect(within(container).getByRole('heading', { name: 'What it does not do yet' })).toBeInTheDocument();
  });
});
