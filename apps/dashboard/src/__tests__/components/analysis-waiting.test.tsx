/**
 * An analysis asked for while another runs waits its turn, and its project
 * says so: how many run before it, and which one is running.
 */

import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import { aheadIn, AnalysisQueueBar, AnalysisStatusBar, placeInLine } from '../../components/analysis-control';
import type { AnalysisStatus } from '@/lib/api';

const idle: AnalysisStatus = { phase: 'idle', progress: 0, message: '', startedAt: null, completedAt: null, error: null, project_id: 'p1', waiting: null, running: null, queued: 0 };

describe('a project that waits its turn', () => {
  it('says how many analyses run before it, and which one is running', () => {
    render(<AnalysisStatusBar status={{ ...idle, waiting: { ahead: 2 }, running: { projectId: 'p9', name: 'litellm', trigger: 'manual' }, queued: 2 }} />);
    expect(screen.getByTestId('analysis-waiting')).toHaveTextContent('Waiting for its turn to be analyzed, behind litellm. 2 analyses run before it; one analysis runs at a time.');
    expect(screen.getByRole('status')).toBeInTheDocument();
  });

  it('counts one, and says when it is next', () => {
    expect(placeInLine(1)).toBe('1 analysis runs before it');
    expect(placeInLine(0)).toBe('It is next');
    render(<AnalysisStatusBar status={{ ...idle, waiting: { ahead: 0 } }} />);
    expect(screen.getByTestId('analysis-waiting')).toHaveTextContent('Waiting for its turn to be analyzed. It is next; one analysis runs at a time.');
  });

  it('says it of a project analyzed before, whose last analysis completed or failed, and nothing of one that does not wait', () => {
    const { rerender, container } = render(<AnalysisStatusBar status={{ ...idle, phase: 'error', error: 'the clone failed', waiting: { ahead: 1 }, running: { projectId: 'p9', name: 'litellm', trigger: 'push' }, queued: 1 }} />);
    expect(screen.getByTestId('analysis-waiting')).toHaveTextContent('1 analysis runs before it');
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    rerender(<AnalysisStatusBar status={idle} />);
    expect(container).toBeEmptyDOMElement();
  });

  it('is told, on a project that does not wait, that asking now would: the button is not what stops it', () => {
    render(<AnalysisStatusBar status={{ ...idle, phase: 'complete', running: { projectId: 'p9', name: 'litellm', trigger: 'manual' }, queued: 1 }} />);
    expect(screen.getByRole('status')).toHaveTextContent('Analyzing litellm (1 more waits its turn). One analysis runs at a time; asked for now, this project waits its turn.');
  });
});

describe('the workspace\'s line', () => {
  const queue = { running: { projectId: 'p9', name: 'litellm', trigger: 'manual' as const }, queued: 2, waiting: [{ projectId: 'p1', name: 'cline' }, { projectId: 'p2', name: 'immich' }] };

  it('names what runs and who waits, in order', () => {
    render(<AnalysisQueueBar queue={queue} />);
    expect(screen.getByRole('status')).toHaveTextContent('Analyzing litellm. 2 more wait their turn: cline, immich. One analysis runs at a time.');
  });

  it('gives each project its place: how many run before it, the one running counted', () => {
    expect(aheadIn(queue, 'p1')).toBe(1);
    expect(aheadIn(queue, 'p2')).toBe(2);
    expect(aheadIn(queue, 'p9')).toBeNull();
    expect(aheadIn({ ...queue, running: null }, 'p1')).toBe(0);
    expect(aheadIn(undefined, 'p1')).toBeNull();
  });
});
