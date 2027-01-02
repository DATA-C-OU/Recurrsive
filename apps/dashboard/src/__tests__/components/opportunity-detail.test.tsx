/**
 * The opportunity view shows the engine's honest model and nothing else.
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { WithActions } from '../../components/with-actions';
import OpportunityDetail, { impactLabel, splitAssumptions } from '../../components/opportunity-detail';
import { fetchMock, jsonResponse, makeOpportunity } from '../fixtures';
import type { Role } from '../../lib/auth-context';
import { ruleOf, type OpportunityStatus, type OpportunityStep } from '../../lib/api';
import { PRODUCT } from '@/lib/product';

const authState: { user: { userId: string; username: string; role: Role }; loading: boolean } = {
  user: { userId: 'u1', username: 'ana', role: 'analyst' },
  loading: false,
};
vi.mock('@/lib/auth-context', () => ({ useAuth: () => authState }));


/** The decision's answer for the PATCH; the opportunity view's other reads (the latest analysis) answer empty. */
function answerDecision(response: Response) {
  fetchMock.mockImplementation((_url: string, init?: RequestInit) => Promise.resolve(init?.method === 'PATCH' ? response : jsonResponse({ data: [], total: 0 })));
}

describe('OpportunityDetail', () => {
  beforeEach(() => {
    fetchMock.mockReset();
    authState.user = { userId: 'u1', username: 'ana', role: 'analyst' };
  });

  it('lists the commits a finding made from the history counted, under its evidence', () => {
    const history = {
      id: '0b1c2d3e-4f50-4a61-8b72-c3d4e5f6a7b9', type: 'historical', source: 'rule:reliability.defect-prone-file',
      description: 'src/upload.ts: the 2 commits the rule read as fixes since 2025-06-23',
      data: { file: 'src/upload.ts', total: 2, commits: [
        { id: '5f3a2b1c9d', at: '2026-03-08T10:00:00.000Z', subject: 'fix: upload fails for docx', fix: true },
        { id: '0a1b2c3d4e', at: '2026-02-27T09:00:00.000Z', subject: 'Revert the retry', fix: true },
      ] },
      entity_ids: [], collected_at: '2026-11-27T20:25:41.673Z', confidence: 0.6,
    };
    render(<OpportunityDetail opportunity={makeOpportunity({ evidence: [...makeOpportunity().evidence, history] })} />);
    expect(screen.getByText(history.description)).toBeInTheDocument();
    const commits = within(screen.getByRole('list', { name: 'Commits counted' })).getAllByRole('listitem');
    expect(commits.map((c) => c.textContent)).toEqual(['2026-03-085f3a2b1c9dfixfix: upload fails for docx', '2026-02-270a1b2c3d4efixRevert the retry']);
    // Evidence that is a place in the code lists no commits
    expect(screen.getAllByRole('list', { name: 'Commits counted' })).toHaveLength(1);
  });

  it('shows the problem as its statements: one paragraph for one, a list for several', () => {
    const { unmount } = render(<OpportunityDetail opportunity={makeOpportunity({ problem: 'src/a.ts has 1,700 lines.' })} />);
    const one = screen.getByRole('heading', { name: 'What is wrong, and where' }).closest('section')!;
    expect(within(one).getByText('src/a.ts has 1,700 lines.').tagName).toBe('P');
    expect(within(one).getAllByRole('list').map((list) => list.getAttribute('aria-label'))).toEqual(['Where it was found']);
    unmount();

    render(<OpportunityDetail opportunity={makeOpportunity({ problem: '`a` is exported from src/a.ts, and no product code uses it.\n`b` and `c` are exported from src/b.ts, and no product code uses them.\n…and 3 more.' })} />);
    const several = screen.getByRole('heading', { name: 'What is wrong, and where' }).closest('section')!;
    // A name written in backticks is code: shown as code, the backticks not shown
    const [statements, places] = within(several).getAllByRole('list');
    expect(within(statements!).getAllByRole('listitem').map((li) => li.textContent)).toEqual([
      'a is exported from src/a.ts, and no product code uses it.',
      'b and c are exported from src/b.ts, and no product code uses them.',
      '…and 3 more.',
    ]);
    expect([...statements!.querySelectorAll('code')].map((c) => c.textContent)).toEqual(['a', 'b', 'c']);
    expect(within(places!).getAllByRole('listitem').map((li) => li.textContent)).toEqual(['package.json:1']);
  });

  it('shows names in backticks as code wherever the engine or the model wrote them, and reads no other markup', () => {
    render(<OpportunityDetail opportunity={makeOpportunity({
      problem: 'A backtick alone (`) stays as written.',
      recommendation: `Delete it, or suppress it with \`${PRODUCT.ignoreMarker} <rule-id> -- <reason>\`. **Not bold**, <b>not a tag</b>.`,
    })} />);
    const recommendation = screen.getByRole('heading', { name: 'How to fix it' }).closest('section')!;
    expect(recommendation.querySelector('code')?.textContent).toBe(`${PRODUCT.ignoreMarker} <rule-id> -- <reason>`);
    expect(recommendation.textContent).toContain('**Not bold**, <b>not a tag</b>.');
    expect(recommendation.querySelector('b')).toBeNull();
    expect(screen.getByText('A backtick alone (`) stays as written.').querySelector('code')).toBeNull();
  });

  it('is read top to bottom: what is wrong, how to fix it, the decision, then what it rests on, closed until opened', () => {
    render(<OpportunityDetail opportunity={makeOpportunity()} onChanged={vi.fn()} />);
    const article = screen.getByRole('article', { name: 'Dependencies without a lockfile' });
    const [wrong, fix, rests] = ['What is wrong, and where', 'How to fix it', 'What it rests on'].map((name) => within(article).getByRole('heading', { name, level: 3 }));
    const decision = within(article).getByRole('region', { name: 'Decision' });
    const order = [wrong!, fix!, decision, rests!];
    for (const [i, el] of order.slice(1).entries()) expect(order[i]!.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    // Every finding of it is one link away: the Findings page, asked for its rule
    expect(within(wrong!.closest('section')!).getByTestId('its-findings').getAttribute('href')).toMatch(/\/findings\?rule=dependency\.missing-lockfile$/);
    // Why it matters is said at its head; the rest is one line each, with what it comes to
    expect(screen.getByTestId('why-it-matters')).toHaveTextContent('Without a lockfile every install resolves versions anew.');
    const rows = [...rests!.closest('section')!.querySelectorAll('details')];
    expect(rows.every((row) => !row.open)).toBe(true);
    expect(rows.map((row) => row.querySelector('summary')!.textContent)).toEqual([
      'Priority Rank 1 of 4 open', 'Effort 0.6 h, size XS', 'Confidence 95%', 'Impact Not quantified', 'How a fix is verified By the next analysis', 'Risk of the change Medium', 'Rule dependency.missing-lockfile',
    ]);
  });

  it('starts with the changes that are for many findings, before what is wrong, each command there to be copied', () => {
    const step = (finding_count: number, over: Partial<OpportunityStep> = {}): OpportunityStep => ({ says: `Upgrade \`kit-${finding_count}\`.`, run: null, about: ['a', 'b'], finding_count, severity: 'high', ...over });
    const steps = [step(41, { says: 'Take each to its fixed version.', run: { command: 'npm update a b', dir: 'web' } }), step(6, { about: ['a', 'b', 'c', 'd', 'e', 'f', 'g'] }), step(5), step(4), step(3), step(2)];
    const { rerender } = render(<OpportunityDetail opportunity={{ ...makeOpportunity(), steps, cases: [], case_count: 72 }} onChanged={vi.fn()} />);
    const start = screen.getByRole('heading', { name: 'Start here' });
    expect(start.compareDocumentPosition(screen.getByRole('heading', { name: /^What is wrong/ })) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    const plan = within(start.closest('section')!).getByTestId('steps');
    expect(within(plan).getAllByRole('listitem').map((li) => li.querySelector('p')!.textContent)).toEqual([
      'Take each to its fixed version. Run it in web. For 41 of the 72 findings. High', 'Upgrade kit-6. For 6 of the 72 findings: a, b, c, d, e and 2 more. High', 'Upgrade kit-5. For 5 of the 72 findings: a, b. High', 'Upgrade kit-4. For 4 of the 72 findings: a, b. High',
    ]);
    expect(within(plan).getByLabelText('The command')).toHaveTextContent('npm update a b');
    expect(within(plan).getAllByRole('button', { name: 'Copy the command' })).toHaveLength(1);
    fireEvent.click(within(plan).getByRole('button', { name: 'Show 2 more' }));
    expect(within(plan).getAllByRole('listitem')).toHaveLength(6);
    // None to say, or a server that does not say it yet
    for (const none of [{ steps: [] }, {}]) {
      rerender(<OpportunityDetail opportunity={{ ...makeOpportunity(), ...none, cases: [], case_count: 2 }} onChanged={vi.fn()} />);
      expect(screen.queryByRole('heading', { name: 'Start here' })).toBeNull();
    }
  });

  it('shows its fix done, in an example a press away, and leads to its rule', () => {
    const example = { language: 'npm', files: [{ file: '.gitignore', change: ' node_modules\n-package-lock.json\n+dist' }], history: 'Ana, 3 commits' };
    const { rerender } = render(<OpportunityDetail opportunity={{ ...makeOpportunity(), example }} onChanged={vi.fn()} />);
    const shown = screen.getByTestId('example');
    expect(shown.closest('details')!.open).toBe(false);
    expect(shown.closest('details')!.querySelector('summary')).toHaveTextContent('See it done, in a small example');
    const lines = [...within(shown).getByRole('region', { name: 'What changes in .gitignore' }).querySelectorAll('[data-line]')];
    expect(lines.map((l) => [l.getAttribute('data-line'), l.lastElementChild!.textContent])).toEqual([['kept', 'node_modules'], ['removed', 'As found: package-lock.json'], ['added', 'As advised: dist']]);
    expect(within(shown).getByRole('region', { name: 'Its history, when it is found:' })).toHaveTextContent('Ana, 3 commits');
    expect(screen.getByRole('link', { name: /^The rule: how sure it is/ })).toHaveAttribute('href', '/rules#dependency.missing-lockfile');
    // A rule that is no more, or a server that does not say it yet
    for (const none of [{ example: null }, {}]) {
      rerender(<OpportunityDetail opportunity={{ ...makeOpportunity(), ...none }} onChanged={vi.fn()} />);
      expect(screen.queryByTestId('example')).toBeNull();
    }
  });

  it('is titled by its page when it is the page, its parts one level up', () => {
    render(<OpportunityDetail titled opportunity={makeOpportunity()} />);
    expect(screen.queryByRole('heading', { name: 'Dependencies without a lockfile' })).toBeNull();
    expect(screen.getByRole('heading', { name: 'How to fix it', level: 2 })).toBeInTheDocument();
  });

  it('its rank leads to the formula that made it', async () => {
    render(<OpportunityDetail opportunity={makeOpportunity()} />);
    expect(screen.getByRole('link', { name: 'Rank 1 of 4' })).toHaveAttribute('href', '#priority');
    window.location.hash = '#priority';
    await waitFor(() => expect(screen.getByTestId('priority-formula').closest('details')).toHaveAttribute('open'));
    window.location.hash = '';
  });

  it('says the impact is not quantified and lists the missing data', () => {
    render(<OpportunityDetail opportunity={makeOpportunity()} />);
    const block = screen.getByTestId('impact-not-quantified');
    expect(block.querySelector('summary')).toHaveTextContent('Impact Not quantified');
    expect(within(block).getByText('Dependency latency and error rates from APM or traces')).toBeInTheDocument();
    expect(screen.queryByTestId('impact-quantified')).not.toBeInTheDocument();
  });

  it('says that nothing measures the effect, where no data would', () => {
    render(<OpportunityDetail opportunity={makeOpportunity({ expected_impact: { summary: 'Slower.', metrics: [], affected_services: [], quantification: { status: 'not_quantified', missing_data: [] } } })} />);
    const block = screen.getByTestId('impact-not-quantified');
    expect(block).toHaveTextContent('No runtime data measures this effect.');
    expect(within(block).queryByRole('list')).not.toBeInTheDocument();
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
    expect(screen.queryByTestId('impact-not-quantified')).not.toBeInTheDocument();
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
            findings: [
              { location: 'package.json:1', verdict: 'confirmed', reason: 'Dependencies with ranges and no lockfile beside it.' },
              { location: 'examples/package.json:1', verdict: 'likely_false_positive', reason: 'An example never installed in CI.' },
            ],
            priority: 'Medium and certain, and a minute to fix: it ranks first on ease.',
            effort: 'One install and one commit; the estimate fits.',
            steps: ['Run npm install', 'Commit package-lock.json'],
            caveats: ['Monorepos keep one lockfile at the root'],
            model: 'claude-sonnet-5-5',
            generated_at: '2026-11-27T20:30:00.000Z',
          },
        })}
      />,
    );
    expect(screen.getByTestId('explanation-label')).toHaveTextContent('Written by a language model (claude-sonnet-5-5)');
    expect(screen.getByTestId('explanation-label')).toHaveTextContent('changes none of them');
    expect(screen.getByText('Installs are not reproducible.')).toBeInTheDocument();
    expect(screen.getByText('Monorepos keep one lockfile at the root')).toBeInTheDocument();
    const checked = screen.getByTestId('explanation-findings');
    expect(within(checked).getAllByRole('listitem').map((li) => li.textContent)).toEqual([
      'package.json:1Confirmed Dependencies with ranges and no lockfile beside it.',
      'examples/package.json:1Likely false positive An example never installed in CI.',
    ]);
    expect(screen.getByText(/It checked 2 of 1 location, those whose code it read:/)).toBeInTheDocument();
    expect(screen.getByTestId('explanation-priority')).toHaveTextContent('Priority here: Medium and certain');
    expect(screen.getByTestId('explanation-effort')).toHaveTextContent('Effort here: One install and one commit');
  });

  it('shows how a debated verdict ended, the first reading it replaced, and each round with the lines it cites', () => {
    render(
      <OpportunityDetail
        opportunity={makeOpportunity({
          explanation: {
            summary: 'A declared package nothing imports.',
            findings: [
              {
                location: 'package.json:71',
                verdict: 'likely_false_positive',
                reason: 'The CSV loader the app uses loads it.',
                debate: {
                  outcome: 'changed',
                  first: { verdict: 'unclear', reason: 'A loader may need it.' },
                  rounds: [
                    { lookups: [{ kind: 'mentions', term: 'd3-dsv' }], evidence: ['"d3-dsv" at package-lock.json:53'], challenge: { stands: true, verdict: 'unclear', reason: 'Only the lockfile names it.', cites: [] } },
                    {
                      lookups: [{ kind: 'mentions', term: 'CSVLoader' }],
                      evidence: ['"CSVLoader" at lib/csv.ts:3'],
                      challenge: { stands: false, verdict: 'likely_false_positive', reason: 'The CSV loader the app uses loads it.', cites: [{ at: 'lib/csv.ts:3', quote: 'import { CSVLoader }' }] },
                      defense: { concedes: true, reason: 'The import settles it.', cites: [] },
                    },
                  ],
                  model: 'claude-opus-5-5',
                  generated_at: '2026-12-08T09:00:00.000Z',
                },
              },
              { location: 'src/a.ts:3', verdict: 'confirmed', reason: 'Not debated.' },
            ],
            priority: 'Low.',
            effort: 'Small.',
            steps: ['Keep it.'],
            caveats: [],
            model: 'claude-opus-5-5',
            generated_at: '2026-12-08T08:00:00.000Z',
          },
        })}
      />,
    );
    const debates = screen.getAllByTestId('debate');
    expect(debates).toHaveLength(1);
    const d = debates[0]!;
    expect(d).toHaveTextContent('Debated: changed from unclear after 2 rounds that added code the first reading had not seen. The summary and plan above were written from the first reading.');
    expect(d).toHaveTextContent('First reading (unclear): A loader may need it.');
    expect(within(d).getByText('How it was debated')).toBeInTheDocument();
    expect(d).toHaveTextContent('Looked up where “CSVLoader” appears.');
    expect(d).toHaveTextContent('"CSVLoader" at lib/csv.ts:3');
    expect(d).toHaveTextContent('Challenge: likely false positive. The CSV loader the app uses loads it.');
    expect(d).toHaveTextContent('lib/csv.ts:3 “import { CSVLoader }”');
    expect(d).toHaveTextContent('Answer: conceded. The import settles it.');
  });

  it('shows where it ranks and its priority with the rule engine\'s numbers', () => {
    render(<OpportunityDetail opportunity={makeOpportunity()} />);
    expect(screen.getByTestId('priority-rank')).toHaveTextContent('Rank 1 of 4 open');
    // The engine's sentence, as the API sends it: the same words as the CLI, the reports and MCP
    expect(screen.getByTestId('priority-formula')).toHaveTextContent('severity 3 (1 location) × confidence 95% ÷ 1 hour of effort = 2.85');
    expect(screen.getByText('Rank 1 of 4')).toBeInTheDocument();
  });

  it('a decided opportunity is not ranked, and says why', () => {
    render(<OpportunityDetail opportunity={makeOpportunity({ status: 'rejected', ranking: { ...makeOpportunity().ranking, rank: null, priority: 0 } })} />);
    expect(screen.getByTestId('priority-rank')).toHaveTextContent('Not ranked (decided)');
    expect(screen.queryByTestId('priority-formula')).not.toBeInTheDocument();
  });

  it('shows no invented score, ROI or risk number: the one number is the rule engine\'s priority, with its formula', () => {
    const { container } = render(<OpportunityDetail opportunity={makeOpportunity()} />);
    expect(container).not.toHaveTextContent(/ROI|score|business value/i);
  });

  it('a rejection asks whether the finding is a false positive and sends the answer', async () => {
    const onChanged = vi.fn();
    answerDecision(jsonResponse({ data: makeOpportunity({ status: 'rejected', false_positive: true }) }));
    render(<OpportunityDetail opportunity={makeOpportunity()} onChanged={onChanged} />);

    fireEvent.click(screen.getByRole('button', { name: 'Reject…' }));
    const save = screen.getByRole('button', { name: 'Reject' });
    fireEvent.change(screen.getByLabelText('Reason (optional)'), { target: { value: 'generated code' } });
    // The why is not answered yet: the browser asks for it at the choice, and nothing is sent
    fireEvent.click(save);
    expect(screen.getByLabelText<HTMLInputElement>(/The finding is wrong here/).validity.valueMissing).toBe(true);
    expect(fetchMock.mock.calls.some(([, i]) => i?.method === 'PATCH')).toBe(false);
    fireEvent.click(screen.getByLabelText(/The finding is wrong here/));
    fireEvent.click(save);

    await waitFor(() => expect(onChanged).toHaveBeenCalled());
    const [url, init] = fetchMock.mock.calls.find(([, i]) => i?.method === 'PATCH')!;
    expect(url).toBe('/api/v1/opportunities/24c341ce-63fc-58b5-927c-8705a7de5b9f');
    expect(init.method).toBe('PATCH');
    expect(JSON.parse(init.body)).toEqual({ status: 'rejected', reason: 'generated code', false_positive: true });
    expect(onChanged.mock.calls[0]![0].status).toBe('rejected');
  });

  it('a finding that was wrong can be told to who makes the rule, by the rule alone', () => {
    const { rerender } = render(<OpportunityDetail opportunity={makeOpportunity({ status: 'rejected', false_positive: false })} />);
    expect(screen.queryByRole('link', { name: 'Tell its makers' })).toBeNull();
    const wrong = makeOpportunity({ status: 'rejected', false_positive: true });
    rerender(<OpportunityDetail opportunity={wrong} />);
    expect(screen.getByRole('link', { name: 'Tell its makers' })).toHaveAttribute('href', PRODUCT.tell('wrong-rule', { rule: ruleOf(wrong) }));
  });

  it('offers one button for each move the server allows, never "validated", the expected one first in weight', () => {
    const buttons = (status: OpportunityStatus) => {
      const { unmount } = render(<OpportunityDetail opportunity={makeOpportunity({ status })} onChanged={vi.fn()} />);
      const decision = screen.getByRole('region', { name: 'Decision' });
      const names = within(decision).queryAllByRole('button').map((b) => b.textContent);
      unmount();
      return names;
    };
    expect(buttons('proposed')).toEqual(['Accept', 'Reject…', 'Archive']);
    expect(buttons('accepted')).toEqual(['Start work', 'Reject…', 'Archive', 'Back to proposed']);
    expect(buttons('in_progress')).toEqual(['Mark fixed', 'Reject…', 'Archive', 'Back to accepted']);
    expect(buttons('implemented')).toEqual(['Back to in progress', 'Reject…']);
    expect(buttons('rejected')).toEqual(['Reopen']);
    expect(buttons('validated')).toEqual([]);
    render(<OpportunityDetail opportunity={makeOpportunity({ status: 'validated' })} onChanged={vi.fn()} />);
    expect(screen.getByTestId('status')).toHaveTextContent(/^Fix verified$/);
    expect(screen.getByTestId('status-guidance')).toHaveTextContent(/^Re-analysis found the rule no longer fires where it did/);
  });

  it('says, where the decision is made, what deciding does and that a fix nobody accepted first is verified too', () => {
    render(<OpportunityDetail opportunity={makeOpportunity({ status: 'proposed' })} onChanged={vi.fn()} />);
    expect(screen.getByTestId('status-guidance')).toHaveTextContent(
      'Accept it to take it on, or reject it with the reason. Fixed before anyone decides, the next analysis verifies it too, if every file it was found in has changed.',
    );
  });

  it('links the issue it is tracked in, with its state, where the decision is made; none when it is not tracked', () => {
    const { unmount } = render(
      <OpportunityDetail opportunity={makeOpportunity({ status: 'accepted', issue: { label: '#12', system: 'GitHub', url: 'https://github.com/org/app/issues/12', state: 'open', updated_at: '2026-12-12T10:00:00Z' } })} onChanged={vi.fn()} />,
    );
    const line = screen.getByTestId('issue-link');
    expect(line).toHaveTextContent(`Tracked as #12 (open) in GitHub. ${PRODUCT.name} keeps it to the decision and to what the next analysis verifies.`);
    expect(within(line).getByRole('link', { name: '#12' })).toHaveAttribute('href', 'https://github.com/org/app/issues/12');
    unmount();
    render(<OpportunityDetail opportunity={makeOpportunity({ status: 'accepted' })} onChanged={vi.fn()} />);
    expect(screen.queryByTestId('issue-link')).toBeNull();
  });

  it('says the history verifies an opportunity made from it, never that the next analysis will', () => {
    const fromHistory = (status: OpportunityStatus) => makeOpportunity({ status, validation: { steps: [], success_criteria: [], verified_by: 'history' } });
    const { unmount } = render(<OpportunityDetail opportunity={fromHistory('implemented')} onChanged={vi.fn()} />);
    expect(screen.getByTestId('status-guidance')).toHaveTextContent(
      'Its rule reads the git history, so an analysis verifies the fix once the history it counted has changed: "How a fix is verified", below, says what has to change, and when that can be. Until then each analysis finds it again, which is not a regression.',
    );
    expect(screen.getByTestId('status-guidance')).not.toHaveTextContent('The next analysis verifies it');
    unmount();
    render(<OpportunityDetail opportunity={fromHistory('accepted')} onChanged={vi.fn()} />);
    expect(screen.getByTestId('status-guidance')).toHaveTextContent('Fix the cause the plan names, and mark it fixed when the change is merged: its rule reads the git history');
  });

  it('accepts in one click', async () => {
    const onChanged = vi.fn();
    answerDecision(jsonResponse({ data: makeOpportunity({ status: 'accepted' }) }));
    render(<OpportunityDetail opportunity={makeOpportunity()} onChanged={onChanged} />);
    fireEvent.click(screen.getByRole('button', { name: 'Accept' }));
    await waitFor(() => expect(onChanged).toHaveBeenCalled());
    const [, init] = fetchMock.mock.calls.find(([, i]) => i?.method === 'PATCH')!;
    expect(JSON.parse(init.body)).toEqual({ status: 'accepted' });
  });

  it('takes the latest decision back where it was made, in place of the move that only goes there', async () => {
    const onChanged = vi.fn();
    const decided = makeOpportunity({ status: 'accepted', before_decision: { at: '2026-12-24T09:00:00.000Z', status: 'proposed' } });
    fetchMock.mockImplementation((_url: string, init?: RequestInit) =>
      Promise.resolve(jsonResponse(init?.method === 'POST' ? { data: { changed: [makeOpportunity()], refused: [] } } : { data: makeOpportunity() })));
    render(<OpportunityDetail opportunity={decided} onChanged={onChanged} />);
    expect(within(screen.getByRole('region', { name: 'Decision' })).getAllByRole('button').map((b) => b.textContent)).toEqual(['Start work', 'Reject…', 'Archive', 'Undo']);
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
    await waitFor(() => expect(onChanged).toHaveBeenCalled());
    const [url, init] = fetchMock.mock.calls.find(([, i]) => i?.method === 'POST')!;
    expect(url).toBe('/api/v1/opportunities/decisions/undo');
    expect(JSON.parse(init.body)).toEqual({ ids: [decided.id] });
    expect(onChanged.mock.calls[0]![0].status).toBe('proposed');
  });

  it('decides by key what its buttons do, and only what they do', async () => {
    const onChanged = vi.fn();
    answerDecision(jsonResponse({ data: makeOpportunity({ status: 'accepted' }) }));
    render(<WithActions><OpportunityDetail opportunity={makeOpportunity()} onChanged={onChanged} /></WithActions>);
    fireEvent.keyDown(document.body, { key: 'f' }); // not from here: it is not being worked on
    expect(fetchMock.mock.calls.some(([, i]) => i?.method === 'PATCH')).toBe(false);
    fireEvent.keyDown(document.body, { key: 'r' });
    expect(screen.getByRole('button', { name: 'Reject…' })).toHaveAttribute('aria-expanded', 'true');
    fireEvent.keyDown(document.body, { key: 'a' });
    await waitFor(() => expect(onChanged).toHaveBeenCalled());
    expect(JSON.parse(fetchMock.mock.calls.find(([, i]) => i?.method === 'PATCH')![1].body)).toEqual({ status: 'accepted' });
  });

  it('the dashboard\'s moves are the server\'s', async () => {
    const { STATUS_TRANSITIONS } = await import('../../../../../packages/opportunities/src/manager');
    const { STATUS_MOVES } = await import('../../lib/api/opportunities');
    expect(STATUS_MOVES).toEqual(STATUS_TRANSITIONS);
  });

  it('shows what was decided and what re-analysis measured', () => {
    render(
      <OpportunityDetail
        opportunity={makeOpportunity({
          status: 'validated',
          resolution: 'verified',
          validated_at: '2026-12-01T10:00:00.000Z',
          actual_impact: { summary: 'Verified by re-analysis: 4 → 0 occurrence(s).', metrics: [], affected_services: [] },
        })}
      />,
    );
    const outcome = screen.getByTestId('outcome');
    expect(outcome).toHaveTextContent('Verified by re-analysis: the rule no longer reports it');
    expect(outcome).toHaveTextContent('4 → 0 occurrence(s)');
    expect(outcome).not.toHaveTextContent('Check yourself');
  });

  it('says what no analysis sees of the fix: with how to fix it, and where the fix is called verified', () => {
    const validation = { steps: [], success_criteria: [], check_yourself: 'Replace the credential where it was issued.' };
    const { rerender } = render(<OpportunityDetail opportunity={makeOpportunity({ validation })} />);
    expect(screen.getByTestId('check-yourself')).toHaveTextContent('Check yourself: Replace the credential where it was issued.');
    rerender(<OpportunityDetail opportunity={makeOpportunity({ validation, status: 'validated', resolution: 'verified', validated_at: '2026-12-01T10:00:00.000Z' })} />);
    expect(screen.getByTestId('outcome')).toHaveTextContent('Check yourselfReplace the credential where it was issued.');
  });

  it('shows the server message when the decision is refused', async () => {
    answerDecision(jsonResponse({ error: 'Forbidden', message: 'Requires analyst role' }, 403));
    render(<OpportunityDetail opportunity={makeOpportunity()} onChanged={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: 'Accept' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Requires analyst role');
  });

  it('shows viewers where it stands and who decides, without the controls', () => {
    authState.user = { userId: 'u2', username: 'vic', role: 'viewer' };
    render(<OpportunityDetail opportunity={makeOpportunity()} onChanged={vi.fn()} />);
    expect(screen.queryByRole('button', { name: 'Accept' })).not.toBeInTheDocument();
    expect(screen.getByTestId('status')).toHaveTextContent('Not decided yet');
    expect(screen.getByText('Analysts and admins record decisions on opportunities.')).toBeInTheDocument();
  });
});

describe('helpers', () => {
  it('splitAssumptions separates effort and confidence statements', () => {
    const r = splitAssumptions(['Effort = 1h', 'Confidence = 0.9', 'Other']);
    expect(r).toEqual({ effort: 'Effort = 1h', confidence: 'Confidence = 0.9', other: ['Other'] });
  });

  describe('an open opportunity without an explanation says why, from what the latest analysis recorded', () => {
    beforeEach(() => {
      fetchMock.mockReset();
      authState.user = { userId: 'u1', username: 'ana', role: 'analyst' };
    });
    const serveRun = (explanations?: Record<string, unknown>) =>
      fetchMock.mockImplementation(() => Promise.resolve(jsonResponse({
        data: [{ id: 'r1', startedAt: '2026-12-07T21:00:00.000Z', completedAt: '2026-12-07T21:01:00.000Z', durationMs: 60000, findingCount: 3, opportunityCount: 2, includeReasoning: Boolean(explanations?.requested), status: 'success', error: null, ...(explanations ? { explanations } : {}) }],
        total: 1,
      })));

    it('explanations off: says so, and an admin is pointed to the Settings', async () => {
      authState.user = { userId: 'u1', username: 'ada', role: 'admin' };
      serveRun({ requested: false, considered: 0, explained: 0, reused: 0, failed: 0, stale_dropped: 0 });
      render(<OpportunityDetail opportunity={makeOpportunity()} />);
      expect(await screen.findByTestId('explanation-missing')).toHaveTextContent('The latest analysis did not ask the model for explanations.');
      expect(screen.getByRole('link', { name: 'Settings' })).toHaveAttribute('href', '/settings');
      expect(String(fetchMock.mock.calls[0]![0])).toMatch(/^\/api\/v1\/analysis\/history/);
    });

    it("this opportunity's explanation failed: says why, and that the next analysis tries again", async () => {
      const o = makeOpportunity();
      const error = 'response introduced figures not present in the evidence: 40%';
      serveRun({ requested: true, considered: 2, explained: 1, reused: 0, failed: 1, stale_dropped: 0, model: 'claude-opus-5-5', error, failures: [{ opportunity_id: o.id, error }] });
      render(<OpportunityDetail opportunity={o} />);
      expect(await screen.findByTestId('explanation-missing')).toHaveTextContent(`The model's explanation failed in the latest analysis: ${error}. The next analysis tries again.`);
      expect(screen.queryByRole('link', { name: 'Settings' })).not.toBeInTheDocument();
    });

    it('no model configured: says what the run recorded', async () => {
      serveRun({ requested: true, considered: 0, explained: 0, reused: 0, failed: 0, stale_dropped: 0, error: 'no language model is configured' });
      render(<OpportunityDetail opportunity={makeOpportunity()} />);
      expect(await screen.findByTestId('explanation-missing')).toHaveTextContent('Explanations were not written in the latest analysis: no language model is configured.');
    });

    it('a decided opportunity asks nothing', () => {
      render(<OpportunityDetail opportunity={makeOpportunity({ status: 'rejected' })} />);
      expect(fetchMock).not.toHaveBeenCalled();
      expect(screen.queryByTestId('explanation-missing')).not.toBeInTheDocument();
    });
  });

  it('impactLabel never prints a number for an unquantified impact', () => {
    expect(impactLabel(makeOpportunity())).toBe('Impact not quantified');
  });
});
