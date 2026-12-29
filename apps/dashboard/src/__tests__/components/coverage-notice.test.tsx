/**
 * What an analysis checked, as a page shows it next to a number computed
 * from its findings.
 */

import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import { CoverageNotice, DimensionScore } from '../../components/coverage-notice';
import { goTo } from '../navigation';
import type { Coverage } from '@/lib/api';
import { PRODUCT } from '@/lib/product';

const base: Coverage = { recorded: true, complete: true, conclusive: true, rules: { run: 40, total: 40 }, failed: [], not_run: [], disabled_rules: [], evidence_skipped: [], asked: [], summary: 'All 40 rules ran.' };

describe('CoverageNotice', () => {
  it('says nothing when every rule ran, when nothing is known yet, or when the analysis predates the record', () => {
    const { container, rerender } = render(<CoverageNotice coverage={base} />);
    expect(container).toBeEmptyDOMElement();
    rerender(<CoverageNotice coverage={undefined} />);
    expect(container).toBeEmptyDOMElement();
    rerender(<CoverageNotice coverage={{ ...base, recorded: false, complete: null, conclusive: null, rules: null, summary: 'not recorded' }} />);
    expect(container).toBeEmptyDOMElement();
  });

  it('says what a complete analysis asked outside the repository, quietly', () => {
    const asked = 'osv.dev was asked about 783 installed package versions: none has a known vulnerability.';
    render(<CoverageNotice coverage={{ ...base, asked: [asked], summary: `All 40 rules ran. ${asked}` }} />);
    expect(screen.getByRole('status')).toHaveTextContent(asked);
    expect(screen.getByRole('status')).not.toHaveTextContent('All 40 rules ran');
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('notes rules left out on purpose, with what ran', () => {
    const summary = '12 of 40 rules ran; left out: ai, docs.';
    render(<CoverageNotice coverage={{ ...base, complete: false, rules: { run: 12, total: 40 }, not_run: ['ai', 'docs'], summary }} />);
    const note = screen.getByRole('status');
    expect(note).toHaveTextContent('Not every rule ran: the numbers here are from those that did.');
    expect(note).toHaveTextContent(summary);
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('notes unavailable rule evidence without claiming an analyzer failed', () => {
    const summary = '47 of 48 rules ran; the git history read is shorter than its window (a shallow clone): architecture.knowledge-concentration.';
    render(<CoverageNotice coverage={{
      ...base,
      complete: false,
      conclusive: false,
      rules: { run: 47, total: 48 },
      evidence_skipped: [{
        rule_id: 'architecture.knowledge-concentration',
        need_id: 'git.history.complete-window',
        state: 'unavailable',
        reason: 'the git history read is shorter than its window (a shallow clone)',
      }],
      summary,
    }} />);
    const note = screen.getByRole('status');
    expect(note).toHaveTextContent('Some rules could not run because required evidence was unavailable.');
    expect(note).toHaveTextContent('architecture.knowledge-concentration: the git history read is shorter than its window (a shallow clone)');
    expect(note).toHaveTextContent('does not show that their issues were fixed');
    expect(note).toHaveTextContent(summary);
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('says a reason many rules share once, naming a few of them and counting the rest', () => {
    const reason = `none of the 2 source files was read (Go 1, Java 1; ${PRODUCT.name} reads TypeScript, JavaScript, Python and Go, and the script of Vue, Svelte and Astro components)`;
    const rules = Array.from({ length: 37 }, (_, i) => `security.rule-${String(i).padStart(2, '0')}`);
    render(<CoverageNotice coverage={{
      ...base, complete: false, conclusive: false, rules: { run: 14, total: 51 },
      code: { files: 2, read: 0, unread: { go: 1, java: 1 } },
      evidence_skipped: rules.map((rule_id) => ({ rule_id, need_id: 'code', state: 'unavailable' as const, reason })),
      summary: `14 of 51 rules ran; ${reason}: ${rules.slice(0, 4).join(', ')} and 33 more.`,
    }} />);
    const note = screen.getByRole('status');
    expect(note.querySelectorAll('li')).toHaveLength(1);
    expect(note).toHaveTextContent(`security.rule-00, security.rule-01, security.rule-02, security.rule-03 and 33 more: ${reason}`);
  });

  it('says the numbers are of the source that was read when every rule ran over part of it', () => {
    const summary = `All 51 rules ran; 3 of 5 source files were not read by the rules that read code (Java 1, Rust 1, Vue 1; ${PRODUCT.name} reads TypeScript, JavaScript, Python and Go, and the script of Vue, Svelte and Astro components).`;
    render(<CoverageNotice coverage={{ ...base, complete: false, rules: { run: 51, total: 51 }, code: { files: 5, read: 2, unread: { go: 1, java: 1, vue: 1 } }, summary }} />);
    expect(screen.getByRole('status')).toHaveTextContent(`3 of 5 source files were not read: the numbers here are of the others.What this leaves out${summary}`);
  });

  it('says which rules ran on part of what they read, and that their silence was not a check', () => {
    render(<CoverageNotice coverage={{
      ...base,
      conclusive: false,
      evidence_partial: [
        { rule_id: 'architecture.hotspot', need_id: 'git.history', reason: 'the git history read is shorter than its window (a shallow clone, or more commits than one analysis reads)' },
        { rule_id: 'reliability.defect-prone-file', need_id: 'git.history', reason: 'the git history read is shorter than its window (a shallow clone, or more commits than one analysis reads)' },
      ],
    }} />);
    const note = screen.getByRole('status');
    expect(note).toHaveTextContent('2 rules ran on part of what they read: the git history read is shorter than its window');
    expect(note).toHaveTextContent('what they did not find was not checked, so their opportunities stay as they were: architecture.hotspot, reliability.defect-prone-file');
  });

  it('alerts when an analyzer failed, naming it and why', () => {
    render(<CoverageNotice coverage={{ ...base, complete: false, conclusive: false, rules: { run: 30, total: 40 }, failed: [{ id: 'security', error: 'parser crashed' }], summary: '30 of 40 rules ran; failed: security.' }} />);
    const alert = screen.getByRole('alert');
    expect(alert).toHaveTextContent('This analysis is incomplete: an analyzer failed.');
    expect(alert).toHaveTextContent('security: parser crashed');
    expect(alert).toHaveTextContent('What it would have found is unknown');
  });
});

describe('files that could not be read', () => {
  it('are named with why when every rule ran and all the source was read (a manifest, a configuration)', () => {
    const summary = 'All 40 rules ran; 1 file could not be read: package.json (it is not JSON).';
    render(<CoverageNotice coverage={{ ...base, unreadable: { count: 1, files: [{ file: 'package.json', reason: 'it is not JSON' }] }, summary }} />);
    expect(screen.getByRole('status')).toHaveTextContent(summary);
  });
});

describe('files a rule could not judge', () => {
  it('says which rule, how many files and why, and that what it did not find there was not checked', () => {
    render(<CoverageNotice coverage={{ ...base, not_assessed: [{ rule_id: 'architecture.unused-export', files: ['a.ts', 'b.ts', 'c.ts', 'd.ts'], reason: 'nothing in their package is known to start' }] }} />);
    expect(screen.getByRole('status')).toHaveTextContent(
      'architecture.unused-export could not judge 4 files: nothing in their package is known to start. What it did not find there was not checked (a.ts, b.ts, c.ts and 1 more).',
    );
  });
});

describe('DimensionScore', () => {
  it('leads a score below 100 to the findings it counts; 100 and not measured are text (never 100 for nothing run)', () => {
    goTo('/projects/werhythm-production');
    const { rerender } = render(<DimensionScore dimension="developer_experience" score={74} />);
    const link = screen.getByRole('link', { name: 'Developer experience 74: its findings' });
    expect(link).toHaveAttribute('href', '/projects/werhythm-production/findings?dimension=developer_experience');
    expect(link).toHaveTextContent('74');

    rerender(<DimensionScore dimension="security" score={100} />);
    expect(screen.queryByRole('link')).toBeNull();
    expect(screen.getByText('100')).toBeInTheDocument();

    rerender(<DimensionScore dimension="security" score={null} />);
    expect(screen.queryByRole('link')).toBeNull();
    expect(screen.getByText('Not measured')).toBeInTheDocument();
  });
});
