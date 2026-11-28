/**
 * The opportunity view shows the engine's honest model and nothing else.
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import OpportunityDetail, { impactLabel, splitAssumptions } from '../../components/opportunity-detail';
import { jsonResponse, makeOpportunity } from '../fixtures';
import type { Role } from '../../lib/auth-context';

const authState: { user: { userId: string; username: string; role: Role }; loading: boolean } = {
  user: { userId: 'u1', username: 'ana', role: 'analyst' },
  loading: false,
};
vi.mock('@/lib/auth-context', () => ({ useAuth: () => authState }));

const fetchMock = global.fetch as ReturnType<typeof vi.fn>;

describe('OpportunityDetail', () => {
  beforeEach(() => {
    fetchMock.mockReset();
    authState.user = { userId: 'u1', username: 'ana', role: 'analyst' };
  });

  it('says the impact is not quantified and lists the missing data', () => {
    render(<OpportunityDetail opportunity={makeOpportunity()} />);
    const block = screen.getByTestId('impact-not-quantified');
    expect(within(block).getByText('Impact not quantified')).toBeInTheDocument();
    expect(within(block).getByText('No runtime data source measures this effect')).toBeInTheDocument();
    expect(screen.queryByTestId('impact-quantified')).not.toBeInTheDocument();
  });

  it('shows a quantified range with its formula and assumptions', () => {
    const o = makeOpportunity({
      expected_impact: {
        summary: 'Output tokens are capped.',
        quantification: {
          status: 'quantified',
          metric: 'Output tokens saved',
          unit: 'tokens',
          low: 1000,
          high: 4000,
          period: 'day',
          formula: 'calls/day × (p95 − cap)',
          assumptions: ['Call volume from the last 7 days of traces'],
          evidence_ids: [],
        },
        metrics: [],
        affected_services: [],
      },
    });
    render(<OpportunityDetail opportunity={o} />);
    const block = screen.getByTestId('impact-quantified');
    expect(block).toHaveTextContent('Output tokens saved: 1000–4000 tokens per day');
    expect(block).toHaveTextContent('calls/day × (p95 − cap)');
    expect(within(block).getByText('Call volume from the last 7 days of traces')).toBeInTheDocument();
    expect(screen.queryByText('Impact not quantified')).not.toBeInTheDocument();
  });

  it('shows effort hours with the effort assumption and confidence with its basis', () => {
    render(<OpportunityDetail opportunity={makeOpportunity()} />);
    expect(screen.getByTestId('effort-hours')).toHaveTextContent('0.6 h');
    expect(screen.getByText(/^Effort = 0.5h \+ 0.1h/)).toBeInTheDocument();
    expect(screen.getByTestId('confidence')).toHaveTextContent('95%');
    expect(screen.getByText(/^Confidence = detection precision of the rule/)).toBeInTheDocument();
  });

  it('says effort is not estimated when the server gives no hours', () => {
    const o = makeOpportunity({ effort: { t_shirt: 'm', skills_required: [], dependencies: [] }, assumptions: [] });
    render(<OpportunityDetail opportunity={o} />);
    expect(screen.getByTestId('effort-hours')).toHaveTextContent('Not estimated');
    expect(screen.getByText('The server did not state how this estimate was made.')).toBeInTheDocument();
  });

  it('falls back to the detection basis when there is no confidence assumption', () => {
    render(<OpportunityDetail opportunity={makeOpportunity({ assumptions: [] })} />);
    expect(screen.getByText(/^Detection basis: Manifest with dependencies/)).toBeInTheDocument();
  });

  it('lists the validation plan steps and success criteria', () => {
    render(<OpportunityDetail opportunity={makeOpportunity()} />);
    const steps = screen.getByTestId('validation-steps');
    expect(within(steps).getAllByRole('listitem')).toHaveLength(2);
    expect(steps).toHaveTextContent('Re-run the analysis; rule dependency.missing-lockfile reports 0 occurrences');
    expect(screen.getByText('dependency.missing-lockfile: 0 occurrences')).toBeInTheDocument();
  });

  it('labels an LLM explanation with its model and shows none when absent', () => {
    const { rerender } = render(<OpportunityDetail opportunity={makeOpportunity()} />);
    expect(screen.queryByTestId('explanation-label')).not.toBeInTheDocument();

    rerender(
      <OpportunityDetail
        opportunity={makeOpportunity({
          explanation: {
            summary: 'Installs are not reproducible.',
            steps: ['Run npm install', 'Commit package-lock.json'],
            caveats: ['Monorepos keep one lockfile at the root'],
            model: 'claude-sonnet-5-5',
            generated_at: '2026-11-27T20:30:00.000Z',
          },
        })}
      />,
    );
    expect(screen.getByTestId('explanation-label')).toHaveTextContent('Written by a language model (claude-sonnet-5-5)');
    expect(screen.getByText('Installs are not reproducible.')).toBeInTheDocument();
    expect(screen.getByText('Monorepos keep one lockfile at the root')).toBeInTheDocument();
  });

  it('shows no invented score, ROI or risk number', () => {
    const { container } = render(<OpportunityDetail opportunity={makeOpportunity()} />);
    expect(container).not.toHaveTextContent(/ROI|score/i);
  });

  it('records a decision with PATCH and shows the updated status', async () => {
    const onChanged = vi.fn();
    fetchMock.mockResolvedValueOnce(jsonResponse({ data: makeOpportunity({ status: 'rejected' }) }));
    render(<OpportunityDetail opportunity={makeOpportunity()} onChanged={onChanged} />);

    fireEvent.change(screen.getByLabelText('Status'), { target: { value: 'rejected' } });
    fireEvent.change(screen.getByLabelText('Reason (optional)'), { target: { value: 'false positive' } });
    fireEvent.click(screen.getByRole('button', { name: 'Update status' }));

    await waitFor(() => expect(onChanged).toHaveBeenCalled());
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(url).toBe('/api/v1/opportunities/24c341ce-63fc-58b5-927c-8705a7de5b9f');
    expect(init.method).toBe('PATCH');
    expect(JSON.parse(init.body)).toEqual({ status: 'rejected', reason: 'false positive' });
    expect(onChanged.mock.calls[0]![0].status).toBe('rejected');
  });

  it('shows the server message when the decision is refused', async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse({ error: 'Forbidden', message: 'Requires analyst role' }, 403));
    render(<OpportunityDetail opportunity={makeOpportunity()} onChanged={vi.fn()} />);
    fireEvent.change(screen.getByLabelText('Status'), { target: { value: 'accepted' } });
    fireEvent.click(screen.getByRole('button', { name: 'Update status' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Requires analyst role');
  });

  it('hides the decision control from viewers', () => {
    authState.user = { userId: 'u2', username: 'vic', role: 'viewer' };
    render(<OpportunityDetail opportunity={makeOpportunity()} onChanged={vi.fn()} />);
    expect(screen.queryByRole('button', { name: 'Update status' })).not.toBeInTheDocument();
  });
});

describe('helpers', () => {
  it('splitAssumptions separates effort and confidence statements', () => {
    const r = splitAssumptions(['Effort = 1h', 'Confidence = 0.9', 'Other']);
    expect(r).toEqual({ effort: 'Effort = 1h', confidence: 'Confidence = 0.9', other: ['Other'] });
  });

  it('impactLabel never prints a number for an unquantified impact', () => {
    expect(impactLabel(makeOpportunity())).toBe('Impact not quantified');
  });
});
