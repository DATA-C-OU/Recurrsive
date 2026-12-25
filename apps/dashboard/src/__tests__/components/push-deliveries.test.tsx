/** What became of each push: what was done first, what nothing here reads counted in one line. */

import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { PushDeliveries } from '@/components/push-deliveries';
import type { PushDelivery } from '@/lib/api';

const push = (id: string, result: PushDelivery['result'], message: string, over: Partial<PushDelivery> = {}): PushDelivery => ({
  id, at: '2026-12-25T08:00:00.000Z', event: 'push', repository: 'org/app', ref: 'refs/heads/main', result, message, projects: [{ id: 'p1', name: 'App' }], ...over,
});
const texts = (rows: HTMLElement[]) => rows.map((r) => r.textContent);

describe('what became of each push', () => {
  it('names the project analyzed and the branch, and says why one failed', () => {
    render(<PushDeliveries list={[push('1', 'analyzed', 'Analyzed App.'), push('2', 'failed', 'Analysis failed: the clone was refused.')]} />);
    const rows = texts(screen.getAllByTestId('push-delivery'));
    expect(rows[0]).toMatch(/^AnalyzedApp · main/);
    expect(rows[1]).toMatch(/^FailedAnalysis failed: the clone was refused\./);
  });

  it('counts those with nothing for a project here in one line, which opens to what each was', () => {
    render(<PushDeliveries list={[push('1', 'ignored', 'No project here tracks the branch wip of org/app.', { projects: [] }), push('2', 'analyzed', 'Analyzed App.'), push('3', 'ignored', 'The branch was deleted.', { projects: [] })]} />);
    const line = screen.getByText('2 deliveries ignored: nothing in them for a project here');
    expect(line.closest('details')).not.toHaveAttribute('open');
    expect(line.closest('details')).toHaveTextContent('No project here tracks the branch wip of org/app.');
  });

  it('shows what came while nothing has been analyzed yet: a ping says that the webhook works', () => {
    render(<PushDeliveries list={[push('1', 'ignored', 'Ping received: deliveries reach this server and are verified.', { event: 'ping', ref: null, projects: [] })]} />);
    expect(screen.getByTestId('push-delivery')).toHaveTextContent('IgnoredPing received: deliveries reach this server and are verified.');
  });
});
