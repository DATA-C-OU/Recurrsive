import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import ProductPage from '@/app/product/page';

describe('Product page', () => {
  it('explains an opportunity and the outcome loop', () => {
    render(<ProductPage />);
    expect(screen.getByRole('heading', { level: 1 }).textContent).toMatch(/evidence attached/);
    for (const part of ['Problem and evidence', 'Confidence and its basis', 'Effort with its formula', 'Impact, or what is missing', 'Validation plan']) {
      expect(screen.getByRole('heading', { name: part })).toBeInTheDocument();
    }
    for (const step of ['Decide', 'Change', 'Re-analyse', 'Verify']) {
      expect(screen.getByRole('heading', { name: step })).toBeInTheDocument();
    }
  });
});
