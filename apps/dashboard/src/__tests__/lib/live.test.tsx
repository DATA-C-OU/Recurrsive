/**
 * Live updates: the tab's one connection to the server's event stream, and
 * what the pages do when the server says something changed. Only the network
 * is replaced: `fetch` (the ticket, the data) and the WebSocket.
 */

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { act, render, screen } from '@testing-library/react';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { LiveProvider, useLiveStatus } from '@/lib/live';
import { useApi, useLiveApi } from '@/hooks/useApi';
import { AnalysisStatusBar, useAnalysisStatus } from '@/components/analysis-control';
import { ProjectsProvider } from '@/lib/projects-context';
import { fetchMock, jsonResponse } from '../fixtures';

const auth = vi.hoisted(() => ({ user: { userId: 'u1', username: 'ada', role: 'viewer' } as { userId: string; username: string; role: string } | null }));
vi.mock('@/lib/auth-context', () => ({ useAuth: () => ({ user: auth.user, loading: false }) }));


/** The network's side of a socket: what the page opened, and what the server does on it. */
class Socket {
  static opened: Socket[] = [];
  onmessage: ((e: { data: string }) => void) | null = null;
  onclose: ((e: { code: number }) => void) | null = null;
  closedByPage: { code?: number; reason?: string } | null = null;
  constructor(public url: string) {
    Socket.opened.push(this);
  }
  close(code?: number, reason?: string) {
    this.closedByPage = { code, reason };
  }
  /** The server says something. */
  says(type: string, data: Record<string, unknown> = {}) {
    act(() => this.onmessage?.({ data: JSON.stringify({ type, timestamp: '2026-12-08T10:00:00.000Z', data }) }));
  }
  /** The connection drops (or the server closes it). */
  drops(code = 1006) {
    act(() => this.onclose?.({ code }));
  }
}

let ticketStatus = 200;
let tickets = 0;
let reads: Record<string, number> = {};

const read = (name: string) => () => fetch(`/api/v1/${name}`).then((r) => r.json() as Promise<{ n: number }>);

/** What a page shows of opportunities. */
function Opportunities() {
  const state = useLiveApi(read('opportunities'), []);
  return <p>opportunities read {state.data?.n ?? 0}</p>;
}

/** What a settings form is filled from. */
function Settings() {
  const state = useApi(read('settings'), []);
  return <p>settings read {state.data?.n ?? 0}</p>;
}

function Status() {
  return <p data-testid="status">{useLiveStatus()}</p>;
}

function Page() {
  return (
    <LiveProvider>
      <Status />
      <Opportunities />
      <Settings />
    </LiveProvider>
  );
}

const status = () => screen.getByTestId('status').textContent;
/** Let promises settle and move the clock. */
const pass = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal('WebSocket', Socket);
  Socket.opened = [];
  auth.user = { userId: 'u1', username: 'ada', role: 'viewer' };
  ticketStatus = 200;
  tickets = 0;
  reads = {};
  fetchMock.mockReset();
  fetchMock.mockImplementation((url: string, init?: RequestInit) => {
    if (url === '/api/auth/ws-ticket') {
      expect(init?.method).toBe('POST');
      tickets += 1;
      return Promise.resolve(ticketStatus === 200
        ? jsonResponse({ data: { ticket: `ticket-${tickets}`, url: 'wss://api.example.test/ws' } })
        : jsonResponse({ error: 'x', message: 'x' }, ticketStatus));
    }
    const name = String(url).replace('/api/v1/', '');
    reads[name] = (reads[name] ?? 0) + 1;
    return Promise.resolve(jsonResponse({ n: reads[name] }));
  });
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('the connection', () => {
  it('is opened with a one-time ticket asked for by POST, and is live once the server says so', async () => {
    render(<Page />);
    expect(status()).toBe('connecting');
    await pass(0);
    expect(Socket.opened).toHaveLength(1);
    expect(Socket.opened[0]!.url).toBe('wss://api.example.test/ws?ticket=ticket-1');
    expect(status()).toBe('connecting');
    Socket.opened[0]!.says('connected');
    expect(status()).toBe('connected');
  });

  it('is not opened while nobody is signed in, and is closed on signing out', async () => {
    auth.user = null;
    const view = render(<Page />);
    await pass(1000);
    expect(tickets).toBe(0);
    expect(status()).toBe('disconnected');

    auth.user = { userId: 'u1', username: 'ada', role: 'viewer' };
    view.rerender(<Page />);
    await pass(0);
    Socket.opened[0]!.says('connected');
    expect(status()).toBe('connected');

    auth.user = null;
    view.rerender(<Page />);
    expect(Socket.opened[0]!.closedByPage).toEqual({ code: 1000, reason: 'Leaving' });
    expect(status()).toBe('disconnected');
    await pass(60_000);
    expect(tickets).toBe(1);
  });

  it('is opened again after a drop, each time with a new ticket, waiting longer each time up to half a minute', async () => {
    render(<Page />);
    await pass(0);
    Socket.opened[0]!.says('connected');
    Socket.opened[0]!.drops();
    expect(status()).toBe('reconnecting');
    await pass(999);
    expect(Socket.opened).toHaveLength(1);
    await pass(1);
    expect(Socket.opened[1]!.url).toBe('wss://api.example.test/ws?ticket=ticket-2');

    // The server stays down: 2 s, 4 s, … never more than 30 s apart, and never given up
    Socket.opened[1]!.drops();
    await pass(2000);
    expect(Socket.opened).toHaveLength(3);
    Socket.opened[2]!.drops();
    expect(status()).toBe('disconnected'); // three in a row: the header says "Offline"
    await pass(4000);
    for (let i = 3; i < 12; i++) {
      Socket.opened[i]!.drops();
      await pass(30_000);
      expect(Socket.opened).toHaveLength(i + 2);
    }

    // And when it is back, it is live again and waits a second after the next drop, not thirty
    Socket.opened.at(-1)!.says('connected');
    expect(status()).toBe('connected');
    const n = Socket.opened.length;
    Socket.opened.at(-1)!.drops();
    await pass(1000);
    expect(Socket.opened).toHaveLength(n + 1);
  });

  it('stops when the ticket is refused because the session ended', async () => {
    render(<Page />);
    await pass(0);
    Socket.opened[0]!.says('connected');
    ticketStatus = 401;
    Socket.opened[0]!.drops(4001);
    await pass(1000);
    expect(status()).toBe('disconnected');
    await pass(120_000);
    expect(tickets).toBe(2);
    expect(Socket.opened).toHaveLength(1);
  });

  it('keeps asking while the dashboard cannot get a ticket (the API server is restarting)', async () => {
    ticketStatus = 502;
    render(<Page />);
    await pass(0);
    expect(Socket.opened).toHaveLength(0);
    expect(status()).toBe('reconnecting');
    ticketStatus = 200;
    await pass(1000);
    expect(Socket.opened).toHaveLength(1);
  });
});

describe('what the pages do with it', () => {
  it.each(['analysis:started', 'analysis:complete', 'analysis:error', 'opportunity:updated', 'opportunity:issue'])('%s makes what is shown of analyses and opportunities read again; a form\'s source is left alone', async (type) => {
    render(<Page />);
    await pass(0);
    Socket.opened[0]!.says('connected');
    expect(screen.getByText('opportunities read 1')).toBeInTheDocument();
    expect(screen.getByText('settings read 1')).toBeInTheDocument();

    Socket.opened[0]!.says(type);
    await pass(300);
    expect(screen.getByText('opportunities read 2')).toBeInTheDocument();
    expect(screen.getByText('settings read 1')).toBeInTheDocument();
  });

  it('progress and findings of a running analysis do not: the status bar follows those itself', async () => {
    render(<Page />);
    await pass(0);
    Socket.opened[0]!.says('connected');
    for (let i = 0; i < 20; i++) Socket.opened[0]!.says(i % 2 ? 'analysis:progress' : 'analysis:finding');
    await pass(5000);
    expect(reads['opportunities']).toBe(1);
  });

  it('several changes in quick succession are read once', async () => {
    render(<Page />);
    await pass(0);
    Socket.opened[0]!.says('connected');
    for (const type of ['analysis:complete', 'analysis:started', 'opportunity:updated', 'opportunity:updated']) Socket.opened[0]!.says(type);
    await pass(300);
    expect(reads['opportunities']).toBe(2);
    await pass(5000);
    expect(reads['opportunities']).toBe(2);
  });

  it('while events keep coming (several analyses, one after another), pages read again every three seconds at most', async () => {
    render(<Page />);
    await pass(0);
    Socket.opened[0]!.says('connected');
    // A run ends and the next starts every half second, for ten seconds
    for (let i = 0; i < 20; i++) {
      Socket.opened[0]!.says(i % 2 ? 'analysis:started' : 'analysis:complete');
      await pass(500);
    }
    await pass(3000);
    // The first after 0.3 s, then one every 3 s: 1 + 4 over those ten seconds and the last one after them
    expect(reads['opportunities']! - 1).toBeGreaterThanOrEqual(4);
    expect(reads['opportunities']! - 1).toBeLessThanOrEqual(5);
    // And the last event is not lost: nothing is left to read afterwards
    const settled = reads['opportunities'];
    await pass(10_000);
    expect(reads['opportunities']).toBe(settled);
  });

  it('a tab nobody is looking at reads nothing, and reads once when it is looked at again', async () => {
    let hidden = false;
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => hidden });
    try {
      render(<Page />);
      await pass(0);
      Socket.opened[0]!.says('connected');
      hidden = true;
      for (let i = 0; i < 5; i++) {
        Socket.opened[0]!.says('opportunity:updated');
        await pass(4000);
      }
      expect(reads['opportunities']).toBe(1);

      hidden = false;
      act(() => { document.dispatchEvent(new Event('visibilitychange')); });
      await pass(300);
      expect(reads['opportunities']).toBe(2);
      // Looking away and back with nothing new reads nothing
      hidden = true;
      act(() => { document.dispatchEvent(new Event('visibilitychange')); });
      hidden = false;
      act(() => { document.dispatchEvent(new Event('visibilitychange')); });
      await pass(5000);
      expect(reads['opportunities']).toBe(2);
    } finally {
      Reflect.deleteProperty(document, 'hidden');
    }
  });

  it('what happened while the connection was down is read when it is back, and not on the first connection', async () => {
    render(<Page />);
    await pass(0);
    Socket.opened[0]!.says('connected');
    await pass(1000);
    expect(reads['opportunities']).toBe(1);

    Socket.opened[0]!.drops();
    await pass(1000);
    Socket.opened[1]!.says('connected');
    await pass(300);
    expect(reads['opportunities']).toBe(2);
    expect(reads['settings']).toBe(1);
  });
});

describe('an analysis started elsewhere', () => {
  it('shows its progress on a page that was idle, follows it, and reads the result when it ends', async () => {
    const idle = { phase: 'complete', progress: 100, message: 'Analysis complete', startedAt: null, completedAt: '2026-12-08T09:00:00.000Z', error: null, project_id: 'p1', running: null, queued: 0 };
    const running = { ...idle, phase: 'analyzing', progress: 40, message: 'Checking security', completedAt: null, running: { projectId: 'p1', name: 'app', trigger: 'schedule' } };
    let now: typeof idle | typeof running = idle;
    let statusReads = 0;
    const plain = fetchMock.getMockImplementation()!;
    fetchMock.mockImplementation((url: string, init?: RequestInit) => {
      if (String(url).startsWith('/api/v1/analysis/status')) {
        statusReads += 1;
        return Promise.resolve(jsonResponse({ data: now }));
      }
      if (String(url).startsWith('/api/v1/projects')) return Promise.resolve(jsonResponse({ data: [], total: 0 }));
      return plain(url, init);
    });

    function StatusBar() {
      return <AnalysisStatusBar status={useAnalysisStatus().data} />;
    }
    render(
      <LiveProvider>
        <ProjectsProvider>
          <StatusBar />
          <Opportunities />
        </ProjectsProvider>
      </LiveProvider>,
    );
    await pass(0);
    Socket.opened[0]!.says('connected');
    await pass(10_000);
    // Idle: nothing is shown and nothing is asked again
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
    expect(statusReads).toBe(1);

    // A schedule starts a run: the server says so, the page asks and shows it
    now = running;
    Socket.opened[0]!.says('analysis:started');
    await pass(300);
    // What the server says it is doing, as it says it: no word of ours in front
    expect(screen.getByRole('status')).toHaveTextContent(/^Checking security \(40%\)$/);

    // While it runs the page follows it by itself
    now = { ...running, progress: 80, message: 'Ranking opportunities' };
    await pass(1500);
    expect(screen.getByRole('status')).toHaveTextContent('Ranking opportunities (80%)');

    // It ends: the bar goes (at the page's next look at the run, within a second and a half) and what the page
    // shows is read again (within three seconds of the last time it was)
    const before = reads['opportunities']!;
    now = { ...idle, completedAt: '2026-12-08T10:00:05.000Z' };
    Socket.opened[0]!.says('analysis:complete');
    await pass(1500);
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
    await pass(1500);
    expect(reads['opportunities']).toBeGreaterThan(before);
    const settled = statusReads;
    await pass(10_000);
    expect(statusReads).toBe(settled);
  });
});

describe('which pages are live', () => {
  const SRC = join(__dirname, '..', '..');
  /** Reads that are not of analyses or opportunities, in the folders where everything else is. */
  const NOT_LIVE = new Set([
    'app/projects/[project]/settings/page.tsx', // the project's schedules: a form's list
    'app/projects/[project]/production/page.tsx', // the production source and its metrics: read on demand
  ]);

  function sources(dir: string): string[] {
    return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
      const path = join(dir, entry.name);
      if (entry.isDirectory()) return sources(path);
      return entry.name.endsWith('.tsx') ? [path] : [];
    });
  }

  it('every read on a project\'s pages and in the shared views is a live one', () => {
    const files = [...sources(join(SRC, 'app/projects')), ...sources(join(SRC, 'components/views'))].map((f) => f.slice(SRC.length + 1));
    expect(files.length).toBeGreaterThan(15);
    const plain = files.filter((f) => !NOT_LIVE.has(f) && /\buseApi\(/.test(readFileSync(join(SRC, f), 'utf8')));
    expect(plain).toEqual([]);
    for (const f of NOT_LIVE) expect(readFileSync(join(SRC, f), 'utf8'), f).toMatch(/\buseApi\(/);
  });

  it.each(['components/sidebar.tsx', 'components/analysis-control.tsx', 'components/opportunity-detail.tsx', 'app/page.tsx'])('%s reads live', (file) => {
    const text = readFileSync(join(SRC, file), 'utf8');
    expect(text).toMatch(/\buseLiveApi\(/);
    expect(text).not.toMatch(/\buseApi\(/);
  });
});
