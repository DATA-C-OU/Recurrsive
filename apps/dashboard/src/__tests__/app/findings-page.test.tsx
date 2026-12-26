/**
 * Findings page: a rule's findings stand under its name once, each saying
 * what is wrong and where (its first file and line, and how many more
 * places), with the opportunity of the rule, where it is decided on. The page is asked by its
 * address: how severe, the category, a health dimension, a rule, and where.
 * Only fetch (the network) is replaced.
 */

import { describe, it, expect, vi } from 'vitest';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import FindingsPage from '../../app/projects/[project]/findings/page';
import { answerProjects, renderProjectPage } from '../project-page';
import type { Finding } from '../../lib/api';
import { fetchMock, jsonResponse, makeOpportunity } from '../fixtures';

vi.mock('@/lib/auth-context', () => ({ useAuth: () => ({ user: { userId: 'u1', username: 'ada', role: 'analyst' }, loading: false }) }));

const finding = (id: string, rule: string, locations: Finding['locations'], occurrences?: number, severity: Finding['severity'] = 'high'): Finding => ({
  id,
  analyzer_id: rule.split('.')[0]!,
  title: `Found by ${rule}`,
  description: `What is wrong in \`${id}\`.\n\nWhy it matters: said once, with the rule.`,
  severity,
  category: 'security',
  evidence: [],
  locations,
  confidence: 0.9,
  tags: [rule],
  metadata: { rule_id: rule, ...(occurrences !== undefined ? { occurrences } : {}) },
  created_at: '2026-12-01T07:00:00.000Z',
});

const lockfile = makeOpportunity({ id: '24c341ce-63fc-58b5-927c-8705a7de5b9f', title: 'Dependencies without a lockfile' });

function serve(findings: Finding[]) {
  fetchMock.mockReset();
  fetchMock.mockImplementation((input: string) => {
    const url = String(input);
    const projects = answerProjects(url);
    if (projects) return Promise.resolve(projects);
    if (url.startsWith('/api/v1/findings/suppressed')) return Promise.resolve(jsonResponse({ data: { applied: [], unused: [], invalid: [] } }));
    if (url.startsWith('/api/v1/findings/summary')) {
      const rules = [...new Set(findings.map((f) => f.metadata!.rule_id!))];
      const by_rule = rules.map((rule) => ({ rule, title: `Found by ${rule}`, findings: findings.filter((f) => f.metadata!.rule_id === rule).length, places: 0 }));
      return Promise.resolve(jsonResponse({ data: { total: findings.length, by_severity: { high: findings.length }, by_category: { security: findings.length }, by_analyzer: {}, by_rule } }));
    }
    if (url.startsWith('/api/v1/findings')) return Promise.resolve(jsonResponse({ data: findings, total: findings.length, limit: 50, offset: 0, has_more: false }));
    if (url.startsWith('/api/v1/opportunities')) return Promise.resolve(jsonResponse({ data: [lockfile], total: 1, limit: 200, offset: 0, has_more: false }));
    return Promise.resolve(jsonResponse({ error: 'not served' }, 404));
  });
}

const asked = (): string[] => fetchMock.mock.calls.map(([u]) => String(u)).filter((u) => u.startsWith('/api/v1/findings?'));

describe('Findings page', () => {
  it('says what is wrong with each finding and where, and links to its opportunity', async () => {
    serve([
      finding('f1', 'dependency.missing-lockfile', [{ file: 'apps/server/package.json', start_line: 3 }, { file: 'apps/web/package.json', start_line: 3 }], 3),
      finding('f2', 'security.no-match', [{ file: 'src/index.ts', start_line: 12 }]),
    ]);
    renderProjectPage(<FindingsPage />, '/findings');
    await screen.findByRole('list', { name: 'Findings' });
    const [first, second] = screen.getAllByTestId('findings-of-rule');

    expect(within(first!).getByRole('heading', { name: 'Found by dependency.missing-lockfile' })).toBeInTheDocument();
    const link = await within(first!).findByRole('link', { name: 'Its opportunity: Dependencies without a lockfile' });
    expect(link.getAttribute('href')).toBe(`/projects/werhythm-production/opportunities/${lockfile.id}`);
    // the finding is opened by what is wrong, said without why its rule matters; where it is stands under it
    const opens = within(first!).getByRole('link', { name: 'What is wrong in f1.' });
    expect(opens.getAttribute('href')).toBe('/projects/werhythm-production/findings/f1');
    expect(opens.closest('li')).toHaveTextContent('What is wrong in f1.apps/server/package.json:3 and 2 more places');
    // how sure the rule is of them is said once
    expect(within(first!).getByText('90% confidence')).toBeInTheDocument();

    // one place; a rule with no opportunity in the list gets no link
    expect(within(second!).getByRole('link', { name: 'What is wrong in f2.' }).closest('li')).toHaveTextContent(/src\/index\.ts:12$/);
    expect(within(second!).queryByRole('link', { name: /^Its opportunity/ })).not.toBeInTheDocument();
  });

  it('says a rule\'s name once for the findings of it that follow one another, and again where they are not as severe', async () => {
    // Seen in production: eight rows down a page, each with the same title, rule and opportunity
    const complex = 'architecture.complex-function';
    serve([
      finding('f1', complex, [{ file: 'src/a.py', start_line: 10 }], 4),
      finding('f2', complex, [{ file: 'src/b.py', start_line: 20 }], 6),
      finding('f3', complex, [{ file: 'src/c.py', start_line: 30 }]),
      finding('f4', 'security.no-match', [{ file: 'src/index.ts', start_line: 12 }]),
      finding('f5', complex, [{ file: 'src/d.py', start_line: 40 }], undefined, 'low'),
    ]);
    renderProjectPage(<FindingsPage />, '/findings');
    await screen.findByRole('list', { name: 'Findings' });
    const groups = screen.getAllByTestId('findings-of-rule');
    expect(groups.map((g) => within(g).getByRole('heading').textContent)).toEqual([`Found by ${complex}`, 'Found by security.no-match', `Found by ${complex}`]);
    expect(groups.map((g) => within(within(g).getByRole('list')).getAllByRole('listitem').length)).toEqual([3, 1, 1]);
    // each finding under the name says its own places
    expect(within(within(groups[0]!).getByRole('list')).getAllByRole('listitem').map((l) => l.querySelector('p')!.textContent)).toEqual(['src/a.py:10 and 3 more places', 'src/b.py:20 and 5 more places', 'src/c.py:30']);
    expect(screen.getAllByText(`Found by ${complex}`, { selector: 'h2' })).toHaveLength(2);
  });

  it('is asked by rule and by where from its address, offers the rules that found something, and shows the places there', async () => {
    const cycle = finding('f1', 'architecture.import-cycle', [{ file: 'src/billing/invoice.ts', start_line: 1 }, { file: 'src/billing/tax.ts', start_line: 1 }, { file: 'lib/money.ts', start_line: 1 }]);
    serve([cycle, finding('f2', 'security.no-match', [{ file: 'src/billing/orders.ts', start_line: 7 }])]);
    renderProjectPage(<FindingsPage />, '/findings?rule=architecture.import-cycle&path=src%2Fbilling');
    await screen.findByRole('list', { name: 'Findings' });
    expect(asked().at(-1)).toContain('rule=architecture.import-cycle');
    expect(asked().at(-1)).toContain('path=src%2Fbilling');
    // the filters in force are the ones shown; the rules are offered by name with how many findings each has
    const rule = await screen.findByLabelText('Rule');
    await waitFor(() => expect(within(rule).getByRole('option', { name: 'Found by architecture.import-cycle (1)', hidden: true })).toBeInTheDocument());
    expect(rule).toHaveValue('architecture.import-cycle');
    expect(screen.getByRole('searchbox', { name: 'Search by path' })).toHaveValue('src/billing');
    expect(within(screen.getByRole('group', { name: 'Filters in force' })).getAllByRole('button').map((b) => b.textContent)).toEqual(['Rule: Found by architecture.import-cycle: take this filter off']);
    // asked where: the first place there, how many more there, and how many elsewhere
    expect(screen.getByText('and 1 more place there (1 place elsewhere)').closest('p')).toHaveTextContent('src/billing/invoice.ts:1 and 1 more place there (1 place elsewhere)');

    // another place is asked for by typing it, once the typing pauses; a filter is taken off by pressing its name
    const where = screen.getByRole('searchbox', { name: 'Search by path' });
    const before = asked().length;
    fireEvent.change(where, { target: { value: ' lib/mon' } });
    fireEvent.change(where, { target: { value: ' lib/money.ts ' } });
    expect(asked()).toHaveLength(before);
    await waitFor(() => expect(asked().at(-1)).toContain('path=lib%2Fmoney.ts'));
    expect(asked().slice(before).some((u) => u.includes('lib%2Fmon&') || u.endsWith('lib%2Fmon'))).toBe(false);
    fireEvent.click(screen.getByRole('button', { name: /^Rule: / }));
    await waitFor(() => expect(asked().at(-1)).not.toContain('rule='));
  });

  it('reads its filters from the address, so a count elsewhere can link to them', async () => {
    serve([finding('f1', 'dependency.missing-lockfile', [{ file: 'package.json', start_line: 1 }])]);
    renderProjectPage(<FindingsPage />, '/findings?severity=high');
    await screen.findByRole('list', { name: 'Findings' });
    expect(await within(screen.getByRole('group', { name: 'Severity' })).findByRole('button', { name: 'High 1' })).toHaveAttribute('aria-pressed', 'true');
    expect(asked().some((u) => u.includes('severity=high'))).toBe(true);
  });

  it('shows the findings a health dimension counts when a score links here, and lets the dimension go', async () => {
    serve([finding('f1', 'security.no-match', [{ file: 'src/index.ts', start_line: 12 }])]);
    renderProjectPage(<FindingsPage />, '/findings?dimension=security');
    await screen.findByRole('list', { name: 'Findings' });
    expect(asked().some((u) => u.includes('dimension=security'))).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: /^Health dimension: Security/ }));
    expect(screen.queryByText(/^Health dimension/)).not.toBeInTheDocument();
    await waitFor(() => expect(asked().at(-1)).not.toContain('dimension='));
  });

  it('counts above the list what the list holds: the summary is asked by the page\'s own filter, and each choice says what it would give', async () => {
    // Seen on a page asked by path: "Total 39" above a list of four
    serve([finding('f1', 'security.no-match', [{ file: 'src/billing/orders.ts', start_line: 7 }]), finding('f2', 'architecture.import-cycle', [{ file: 'src/billing/tax.ts', start_line: 1 }])]);
    const counted = (): string[] => fetchMock.mock.calls.map(([u]) => String(u)).filter((u) => u.startsWith('/api/v1/findings/summary'));
    renderProjectPage(<FindingsPage />, '/findings?path=src%2Fbilling&severity=high');
    await screen.findByRole('list', { name: 'Findings' });
    // the same filter asks the list and its counts
    for (const part of ['path=src%2Fbilling', 'severity=high']) {
      expect(asked().at(-1)).toContain(part);
      expect(counted().at(-1)).toContain(part);
    }
    // each severity and category offers what it would list; a severity there is none of is not offered
    const severities = screen.getByRole('group', { name: 'Severity' });
    await waitFor(() => expect(within(severities).getAllByRole('button').map((b) => b.textContent)).toEqual(['All 2', 'High 2']));
    expect(within(screen.getByLabelText('Category')).getByRole('option', { name: 'Security (2)', hidden: true })).toBeInTheDocument();

    // a choice changed asks the counts again
    fireEvent.click(within(severities).getByRole('button', { name: 'All 2' }));
    await waitFor(() => expect(counted().at(-1)).not.toContain('severity='));
    expect(counted().at(-1)).toContain('path=src%2Fbilling');
  });

  it('offers a category in force even when nothing is listed of it', async () => {
    serve([finding('f1', 'security.no-match', [{ file: 'src/index.ts', start_line: 12 }])]);
    renderProjectPage(<FindingsPage />, '/findings?category=performance');
    await waitFor(() => expect(screen.getAllByLabelText('Category').at(-1)).toHaveValue('performance'));
    expect(within(screen.getAllByLabelText('Category').at(-1)!).getByRole('option', { name: 'Performance (0)', hidden: true })).toBeInTheDocument();
  });
});
