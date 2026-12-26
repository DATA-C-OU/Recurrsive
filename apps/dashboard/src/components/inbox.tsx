"use client";

/**
 * @module Inbox
 *
 * What to do now: every opportunity that asks something, once, in the first
 * section it fits, the most pressing section first; and what the latest
 * analysis closed. The one thing to do next is open where it stands, with
 * the change to start with or the code of its first place, why it comes first
 * and the one button.
 */

import Link from 'next/link';
import { CheckCircle2, ChevronRight } from 'lucide-react';
import { buttonClass } from '@/components/button-class';
import { SeverityBadge } from '@/components/category-badge';
import { CodeBlock, PlaceText } from '@/components/code-block';
import { useFew } from '@/components/few';
import { Inline } from '@/components/inline';
import { OpportunityStatusBadge } from '@/components/opportunity-status-badge';
import { Step } from '@/components/steps';
import { useLiveApi } from '@/hooks/useApi';
import { getOpportunity, type Inbox, type InboxItem, type InboxSection } from '@/lib/api';
import { formatCount, formatHours, plural } from '@/lib/format';
import { useProjectHref } from '@/lib/projects-context';

/** How many of a section are listed before the rest are one press away. */
const SHOWN = 5;

const ACT: Readonly<Record<NonNullable<InboxItem['action']>, string>> = {
  decide: 'Read it and decide',
  fix: 'Open it and fix it',
  analyze: 'Open it',
};

/** How many more places an opportunity has than its first, in words; nothing when it has one. */
function morePlaces(item: InboxItem): string | null {
  return item.first_place && item.places > 1 ? `and ${plural(item.places - 1, 'more place')}` : null;
}

function NextUp({ item }: { item: InboxItem }) {
  const href = useProjectHref();
  const full = useLiveApi(() => getOpportunity(item.id), [item.id]);
  const [first] = full.data?.cases ?? [];
  const [start] = full.data?.steps ?? [];
  const [place] = first?.locations ?? [];
  const to = href(`/opportunities/${encodeURIComponent(item.id)}`);
  return (
    <div className="space-y-3 p-5" data-testid="next-up">
      <p className="text-xs font-semibold text-brand">Do this next</p>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <h3 className="text-base font-semibold text-ink">
          <Link href={to} className="hover:underline">{item.title}</Link>
        </h3>
        <SeverityBadge severity={item.severity} />
        {item.status !== 'proposed' && <OpportunityStatusBadge status={item.status} />}
      </div>
      {first && <p className="max-w-[var(--rc-reading-max)] break-words text-sm text-ink"><Inline text={first.statement} /></p>}
      {/* Where one change settles many findings it is what to do next, and is said here; else the code of the first place says what it is about */}
      {start
        ? <div data-testid="start-with"><p className="mb-1 text-sm font-medium text-ink">Start with</p><Step step={start} of={full.data?.case_count ?? 0} /></div>
        : place && <CodeBlock place={place} />}
      <p className="text-sm text-muted"><span className="font-medium text-ink">Why first.</span> {item.why}</p>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <Link href={to} className={buttonClass('primary')}>{item.action ? ACT[item.action] : 'Open it'}</Link>
        {/* That it is to be decided, the button says already */}
        {item.action !== 'decide' && <p className="text-sm text-muted"><Inline text={item.next} /></p>}
      </div>
    </div>
  );
}

/**
 * One opportunity in a list: how grave, what, where, and how long. On a wide
 * page a line of columns; on a phone what it is and where come first, each
 * on the whole width, and how grave and how long under them. Its place is
 * written whole at any width (`PlaceText`): cut short, "litellm/caching/caching_han…"
 * named neither the file nor the line.
 */
function Row({ item }: { item: InboxItem }) {
  const href = useProjectHref();
  const more = morePlaces(item);
  const closed = item.status === 'validated' || item.status === 'archived';
  return (
    <li>
      <Link href={href(`/opportunities/${encodeURIComponent(item.id)}`)} className="flex items-center gap-4 px-5 py-3 hover:bg-raised max-sm:flex-wrap max-sm:gap-x-3 max-sm:gap-y-1.5">
        <span className="w-20 shrink-0 max-sm:order-2 max-sm:w-auto"><SeverityBadge severity={item.severity} /></span>
        <span className="min-w-0 flex-1 max-sm:order-1 max-sm:basis-full">
          <span className="block text-sm font-medium text-ink">{item.title}</span>
          {/* Of one the analysis closed, what became of it is all there is to say; of one that waits for time, when it can be known */}
          {closed || (item.action === null && item.next !== '')
            ? <span className="block text-xs text-muted">{item.why}{item.next !== '' && <> <Inline text={item.next} /></>}</span>
            : item.first_place && (
              <span className="block font-mono text-xs text-muted wrap-anywhere" data-testid="row-place">
                <PlaceText name={item.first_place} />{more && <span className="font-sans"> {more}</span>}
              </span>
            )}
        </span>
        {(item.status === 'accepted' || item.status === 'in_progress') && <span className="max-sm:order-3"><OpportunityStatusBadge status={item.status} /></span>}
        {item.action !== null && item.effort_hours !== null && <span className="shrink-0 text-xs tabular-nums text-muted max-sm:order-4">{formatHours(item.effort_hours)}</span>}
        <ChevronRight className="h-4 w-4 shrink-0 text-faint max-sm:hidden" aria-hidden="true" />
      </Link>
    </li>
  );
}

function SectionOf({ section, next }: { section: InboxSection; next: InboxItem | null }) {
  const opened = section.items.find((i) => i.id === next?.id);
  const rest = section.items.filter((i) => i !== opened);
  const { shown, more } = useFew(rest, SHOWN);
  const heading = `inbox-${section.key}`;
  return (
    <section className="card overflow-hidden" aria-labelledby={heading}>
      <div className="border-b border-line px-5 py-3">
        <h2 id={heading} className="text-sm font-semibold text-ink">
          {section.title} <span className="font-normal tabular-nums text-muted">{formatCount(section.items.length)}</span>
        </h2>
        <p className="text-xs text-muted">{section.says}</p>
      </div>
      {opened && <NextUp item={opened} />}
      {shown.length > 0 && (
        <ul className={opened ? 'divide-y divide-line border-t border-line' : 'divide-y divide-line'} aria-label={section.title}>
          {shown.map((item) => <Row key={item.id} item={item} />)}
        </ul>
      )}
      {more && <div className="border-t border-line px-5 py-2.5">{more}</div>}
    </section>
  );
}

export function InboxView({ inbox }: { inbox: Inbox }) {
  return (
    <div className="space-y-4" data-testid="inbox">
      {inbox.next === null && (
        <div className="card flex items-center gap-3 p-5">
          <CheckCircle2 className="h-5 w-5 shrink-0 text-success" aria-hidden="true" />
          <p className="text-sm text-ink">Nothing to do: no opportunity asks for a decision, a fix or an analysis.</p>
        </div>
      )}
      {inbox.sections.map((s) => <SectionOf key={s.key} section={s} next={inbox.next} />)}
    </div>
  );
}
