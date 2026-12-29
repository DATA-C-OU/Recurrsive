/**
 * @module LiveIndicator
 *
 * Says when this tab stops hearing the server's events, and what that means
 * for the person: a reload shows what changed elsewhere. While it hears them,
 * which is the normal state, it takes no room and says nothing.
 */

'use client';

import type { ConnectionStatus } from '@/lib/live';
import { useServerAway } from '@/lib/server-away';

const STATUS: Record<ConnectionStatus, { label: string; hint: string; tone: string; dot: string }> = {
  connected: {
    label: 'Live',
    hint: 'Pages update on their own when an analysis runs or a decision is made.',
    tone: 'border-success/30 text-success',
    dot: 'bg-success',
  },
  connecting: {
    label: 'Connecting',
    hint: 'Connecting for live updates.',
    tone: 'border-warning/30 text-warning',
    dot: 'bg-warning motion-safe:animate-pulse',
  },
  reconnecting: {
    label: 'Reconnecting',
    hint: 'The connection for live updates dropped; it is being opened again.',
    tone: 'border-warning/30 text-warning',
    dot: 'bg-warning motion-safe:animate-pulse',
  },
  disconnected: {
    label: 'Updates paused',
    hint: 'No connection for live updates. Reload a page to see what changed elsewhere.',
    tone: 'border-line text-muted',
    dot: 'bg-disabled',
  },
};

export function LiveIndicator({ status }: { status: ConnectionStatus }) {
  const away = useServerAway();
  // Connected, and connecting at first load, is how it should be: nothing to say
  if (status === 'connected' || status === 'connecting') return null;
  // The server is away altogether: that is said once, for the page (components/said.tsx)
  if (away) return null;
  const { label, hint, tone, dot } = STATUS[status];
  return (
    <span role="status" title={hint} className={`inline-flex items-center gap-1.5 rounded-full border bg-sidebar px-2.5 py-1 text-xs font-medium ${tone}`}>
      <span aria-hidden="true" className={`h-1.5 w-1.5 rounded-full ${dot}`} />
      {label}
      <span className="sr-only">. {hint}</span>
    </span>
  );
}
