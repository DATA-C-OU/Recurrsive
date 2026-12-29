import { describe, it, expect, vi, afterEach } from 'vitest';
import { fireEvent, render, screen, within, cleanup } from '@testing-library/react';

// Ensure cleanup between tests
afterEach(() => {
  cleanup();
});

// Mock next/link to render as a plain anchor
vi.mock('next/link', () => ({
  default: ({ href, children, ...props }: { href: string; children: React.ReactNode; [key: string]: unknown }) => (
    <a href={href} {...props}>{children}</a>
  ),
}));

import { Footer } from '@/components/Footer';
import { PRODUCT } from '@/lib/product';

describe('Footer', () => {
  it('renders without crashing', () => {
    const { container } = render(<Footer />);
    expect(container.querySelector('footer')).toBeInTheDocument();
  });

  it('renders the brand name', () => {
    render(<Footer />);
    const matches = screen.getAllByText(PRODUCT.name);
    expect(matches.length).toBeGreaterThanOrEqual(1);
  });

  it('renders all footer section headings', () => {
    render(<Footer />);
    const footer = screen.getAllByRole('contentinfo')[0];
    const headings = within(footer).getAllByRole('heading', { level: 2 });
    const headingTexts = headings.map((h) => h.textContent);
    expect(headingTexts).toEqual(['Product', 'Docs', 'Open source']);
  });

  it('renders key product links', () => {
    const { container } = render(<Footer />);
    const footer = container.querySelector('footer')!;
    const links = footer.querySelectorAll('a');
    const hrefs = Array.from(links).map((l) => l.getAttribute('href'));
    expect(hrefs).toContain('/product');
    expect(hrefs).toContain('/changelog');
  });

  it('renders key resources links', () => {
    const { container } = render(<Footer />);
    const footer = container.querySelector('footer')!;
    const links = footer.querySelectorAll('a');
    const hrefs = Array.from(links).map((l) => l.getAttribute('href'));
    expect(hrefs).toContain('/docs/your-data');
    expect(hrefs).toContain('/docs/getting-started');
    expect(hrefs).toContain('/docs/api-reference');
    expect(hrefs).toContain('/docs/cli-reference');
    expect(hrefs).not.toContain('/docs/plugin-sdk');
  });

  it('does not link to removed pages', () => {
    const { container } = render(<Footer />);
    const hrefs = Array.from(container.querySelectorAll('a')).map((l) => l.getAttribute('href') ?? '');
    for (const removed of ['/pricing', '/cloud', '/marketplace', '/partners', '/about', '/blog']) {
      expect(hrefs.some((h) => h === removed || h.startsWith(`${removed}/`))).toBe(false);
    }
  });

  it('renders company links', () => {
    const { container } = render(<Footer />);
    const footer = container.querySelector('footer')!;
    const links = footer.querySelectorAll('a');
    const hrefs = Array.from(links).map((l) => l.getAttribute('href'));
    expect(hrefs).toContain('/contact');
  });

  it('renders copyright text with current year', () => {
    const { container } = render(<Footer />);
    const year = new Date().getFullYear();
    expect(container.textContent).toContain(`© ${year} ${PRODUCT.company}. ${PRODUCT.name} is open source under the Apache License 2.0.`);
  });

  it('draws the site in the theme chosen there, light until one is', () => {
    render(<Footer />);
    const themes = within(screen.getByRole('group', { name: 'Theme' }));
    expect(themes.getByRole('radio', { name: 'Light' })).toBeChecked();
    fireEvent.click(themes.getByRole('radio', { name: 'Dark' }));
    expect(document.documentElement).toHaveAttribute('data-theme', 'dark');
    expect(localStorage.getItem('theme')).toBe('dark');
    fireEvent.click(themes.getByRole('radio', { name: 'Light' }));
    expect(document.documentElement).not.toHaveAttribute('data-theme');
  });

  it('renders social links with external targets', () => {
    const { container } = render(<Footer />);
    const footer = container.querySelector('footer')!;
    const externalLinks = footer.querySelectorAll('a[target="_blank"]');
    expect(externalLinks.length).toBeGreaterThanOrEqual(2);
  });

  it('renders GitHub social link with correct href', () => {
    const { container } = render(<Footer />);
    const footer = container.querySelector('footer')!;
    const githubLink = footer.querySelector(`a[href="${PRODUCT.source}"]`);
    expect(githubLink).not.toBeNull();
  });
});
