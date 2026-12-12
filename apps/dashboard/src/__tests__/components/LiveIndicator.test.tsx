/**
 * The header's indicator speaks only when the tab stops hearing the server's
 * events, and then says what that means for the person reading the page.
 * Connected is the normal state: it takes no room and says nothing.
 */

import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import { LiveIndicator } from '../../components/LiveIndicator';

describe('LiveIndicator', () => {
  it.each(['connected', 'connecting'] as const)('says nothing while %s', (status) => {
    const { container } = render(<LiveIndicator status={status} />);
    expect(container).toBeEmptyDOMElement();
  });

  it('says updates are paused, and what to do instead, when there is no connection', () => {
    render(<LiveIndicator status="disconnected" />);
    const status = screen.getByRole('status');
    expect(status).toHaveTextContent('Updates paused. No connection for live updates. Reload a page to see what changed elsewhere.');
    expect(status).toHaveAttribute('title', 'No connection for live updates. Reload a page to see what changed elsewhere.');
  });

  it('says it is reconnecting while a dropped connection is opened again', () => {
    render(<LiveIndicator status="reconnecting" />);
    expect(screen.getByRole('status')).toHaveTextContent(/^Reconnecting\./);
  });
});
