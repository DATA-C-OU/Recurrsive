"use client";

/**
 * @module PushDeliveries
 *
 * What became of the pushes a git host told the server about: those it did
 * something with first, and those nothing here reads (a branch no project
 * tracks) counted in one line that opens. Until one has done something, what
 * came is shown as it is: that is who is setting the webhook up.
 */

import { Tag, type Tone } from '@/components/callout';
import { useFew } from '@/components/few';
import { More } from '@/components/opens';
import type { PushDelivery } from '@/lib/api';
import { formatDateTime, plural, timeAgo } from '@/lib/format';

/** How many are listed before the rest are one press away. */
const SHOWN = 5;

const RESULT: Record<PushDelivery['result'], { label: string; tone: Tone | 'neutral' }> = {
  queued: { label: 'Waiting', tone: 'info' },
  analyzed: { label: 'Analyzed', tone: 'success' },
  already_queued: { label: 'Already waiting', tone: 'info' },
  ignored: { label: 'Ignored', tone: 'neutral' },
  rejected: { label: 'Refused', tone: 'danger' },
  failed: { label: 'Failed', tone: 'danger' },
};

/** `refs/heads/main` as people say it. */
const branchOf = (ref: string | null): string | null => (ref?.startsWith('refs/heads/') ? ref.slice('refs/heads/'.length) : null);

function Deliveries({ list }: { list: readonly PushDelivery[] }) {
  const { shown, more } = useFew(list, SHOWN);
  return (
    <>
      <ul className="divide-y divide-line">
        {shown.map((d) => {
          const branch = branchOf(d.ref);
          return (
            <li key={d.id} className="flex flex-wrap items-baseline gap-x-3 gap-y-1 py-2 text-sm" data-testid="push-delivery">
              <Tag tone={RESULT[d.result].tone}>{RESULT[d.result].label}</Tag>
              <span className="min-w-0 flex-1 basis-60 wrap-anywhere text-ink">
                {d.result === 'analyzed' && d.projects.length > 0 ? d.projects.map((p) => p.name).join(', ') : d.message}
                {d.result === 'analyzed' && branch && <span className="text-muted"> · {branch}</span>}
              </span>
              <span className="text-xs text-muted" title={formatDateTime(d.at)}>{timeAgo(d.at)}</span>
            </li>
          );
        })}
      </ul>
      {more && <div className="py-2">{more}</div>}
    </>
  );
}

export function PushDeliveries({ list }: { list: readonly PushDelivery[] }) {
  const ignored = list.filter((d) => d.result === 'ignored');
  const acted = list.filter((d) => d.result !== 'ignored');
  if (acted.length === 0) return <Deliveries list={ignored} />;
  return (
    <>
      <Deliveries list={acted} />
      {ignored.length > 0 && (
        <More summary={`${plural(ignored.length, 'delivery', 'deliveries')} ignored: nothing in them for a project here`}>
          <Deliveries list={ignored} />
        </More>
      )}
    </>
  );
}
