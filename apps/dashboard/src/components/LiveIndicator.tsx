/**
 * @module LiveIndicator
 *
 * Says whether this tab hears the server's events, and what that means for
 * the person: "Live" pages update on their own; otherwise a reload shows
 * what changed elsewhere.
 */

'use client';

import type { ConnectionStatus } from '@/lib/live';

const STATUS: Record<ConnectionStatus, { label: string; hint: string; tone: string; dot: string }> = {
  connected: {
    label: 'Live',
    hint: 'Pages update on their own when an analysis runs or a decision is made.',
    tone: 'border-emerald-400/30 text-emerald-300',
    dot: 'bg-emerald-400',
  },
  connecting: {
    label: 'Connecting',
    hint: 'Connecting for live updates.',
    tone: 'border-amber-400/30 text-amber-200',
    dot: 'bg-amber-300 motion-safe:animate-pulse',
  },
  reconnecting: {
    label: 'Reconnecting',
    hint: 'The connection for live updates dropped; it is being opened again.',
    tone: 'border-amber-400/30 text-amber-200',
    dot: 'bg-amber-300 motion-safe:animate-pulse',
  },
  disconnected: {
    label: 'Offline',
    hint: 'No connection for live updates. Reload a page to see what changed elsewhere.',
    tone: 'border-white/15 text-slate-300',
    dot: 'bg-slate-400',
  },
};

export function LiveIndicator({ status }: { status: ConnectionStatus }) {
  const { label, hint, tone, dot } = STATUS[status];
  return (
    <span role="status" title={hint} className={`inline-flex items-center gap-1.5 rounded-full border bg-black/20 px-2.5 py-1 text-[11px] font-medium ${tone}`}>
      <span aria-hidden="true" className={`h-1.5 w-1.5 rounded-full ${dot}`} />
      {label}
      <span className="sr-only">. {hint}</span>
    </span>
  );
}
