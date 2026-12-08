/**
 * The header's indicator says whether the tab hears the server's events and
 * what that means for the person reading the page.
 */

import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import { LiveIndicator } from '../../components/LiveIndicator';

describe('LiveIndicator', () => {
  it('says "Live" and what that means while connected', () => {
    render(<LiveIndicator status="connected" />);
    const status = screen.getByRole('status');
    expect(status).toHaveTextContent('Live. Pages update on their own when an analysis runs or a decision is made.');
    expect(status).toHaveAttribute('title', 'Pages update on their own when an analysis runs or a decision is made.');
  });

  it('says "Offline" and what to do instead', () => {
    render(<LiveIndicator status="disconnected" />);
    expect(screen.getByRole('status')).toHaveTextContent('Offline. No connection for live updates. Reload a page to see what changed elsewhere.');
  });

  it.each([
    ['connecting', 'Connecting'],
    ['reconnecting', 'Reconnecting'],
  ] as const)('says "%s" while the connection is being opened', (status, label) => {
    render(<LiveIndicator status={status} />);
    expect(screen.getByRole('status')).toHaveTextContent(new RegExp(`^${label}\\.`));
  });
});
