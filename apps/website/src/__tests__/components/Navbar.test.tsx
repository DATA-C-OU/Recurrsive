import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup, within } from '@testing-library/react';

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

import { Navbar } from '@/components/Navbar';
import { PLACES } from '@/lib/pages';
import { PRODUCT } from '@/lib/product';

describe('Navbar', () => {
  it('renders without crashing', () => {
    const { container } = render(<Navbar places={PLACES} />);
    expect(container.querySelector('header')).toBeInTheDocument();
  });

  it('renders the logo link pointing to /', () => {
    const { container } = render(<Navbar places={PLACES} />);
    const logoLink = container.querySelector('a[href="/"]');
    expect(logoLink).not.toBeNull();
    expect(logoLink!.textContent).toContain(PRODUCT.name);
  });

  it('renders all main navigation links', () => {
    const { container } = render(<Navbar places={PLACES} />);
    const links = container.querySelectorAll('a');
    const hrefs = Array.from(links).map((l) => l.getAttribute('href'));
    expect(hrefs).toContain('/product');
    expect(hrefs).toContain('/docs');
    expect(hrefs).toContain('/compare');
    expect(hrefs).toContain('/changelog');
  });

  it('renders Product link pointing to /product', () => {
    const { container } = render(<Navbar places={PLACES} />);
    const productLink = container.querySelector('a[href="/product"]');
    expect(productLink).not.toBeNull();
    expect(productLink!.textContent).toContain('Product');
  });

  it('does not link to removed pages', () => {
    const { container } = render(<Navbar places={PLACES} />);
    const hrefs = Array.from(container.querySelectorAll('a')).map((l) => l.getAttribute('href') ?? '');
    for (const removed of ['/pricing', '/cloud', '/marketplace', '/partners', '/about', '/blog']) {
      expect(hrefs.some((h) => h === removed || h.startsWith(`${removed}/`))).toBe(false);
    }
  });

  it('renders Get Started CTA button', () => {
    render(<Navbar places={PLACES} />);
    const ctaButtons = screen.getAllByText('Get started');
    expect(ctaButtons.length).toBeGreaterThanOrEqual(1);
  });

  it('renders GitHub CTA button', () => {
    render(<Navbar places={PLACES} />);
    const githubButtons = screen.getAllByText('GitHub');
    expect(githubButtons.length).toBeGreaterThanOrEqual(1);
  });

  it('renders mobile menu toggle button', () => {
    render(<Navbar places={PLACES} />);
    expect(screen.getByLabelText('Open navigation menu')).toBeInTheDocument();
  });

  it('opens mobile menu when toggle is clicked', () => {
    render(<Navbar places={PLACES} />);
    const toggle = screen.getByLabelText('Open navigation menu');
    fireEvent.click(toggle);
    expect(screen.getByLabelText('Close navigation menu')).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByRole('navigation', { name: 'Mobile navigation' })).toBeInTheDocument();
  });

  it('closes the mobile menu when Escape is pressed', () => {
    render(<Navbar places={PLACES} />);
    fireEvent.click(screen.getByLabelText('Open navigation menu'));
    expect(screen.getByRole('navigation', { name: 'Mobile navigation' })).toBeInTheDocument();

    fireEvent.keyDown(window, { key: 'Escape' });

    expect(screen.queryByRole('navigation', { name: 'Mobile navigation' })).not.toBeInTheDocument();
    expect(screen.getByLabelText('Open navigation menu')).toHaveAttribute('aria-expanded', 'false');
  });

  it('closes mobile menu when a link is clicked', () => {
    render(<Navbar places={PLACES} />);
    fireEvent.click(screen.getByLabelText('Open navigation menu'));
    const mobileNavigation = screen.getByRole('navigation', { name: 'Mobile navigation' });
    fireEvent.click(within(mobileNavigation).getByRole('link', { name: 'Product' }));
    expect(screen.queryByRole('navigation', { name: 'Mobile navigation' })).not.toBeInTheDocument();
    expect(screen.getByLabelText('Open navigation menu')).toHaveAttribute('aria-expanded', 'false');
  });
});
