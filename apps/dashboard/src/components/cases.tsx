"use client";

/**
 * @module Cases
 *
 * What is wrong, and where: each finding of an opportunity's rule, with the
 * code it points at, the commits it counted and what the model read there.
 * The first are open; each of the others opens where it is.
 */

import clsx from 'clsx';
import { ChevronRight } from 'lucide-react';
import { CodeBlock, placeName } from '@/components/code-block';
import { DebateNote } from '@/components/debate-note';
import { EvidenceCommits } from '@/components/evidence-commits';
import { Inline } from '@/components/inline';
import { VERDICT } from '@/components/verdict';
import type { FindingReading, OpportunityCase, PlaceWithCode } from '@/lib/api';
import { plural } from '@/lib/format';

/** Cases, and places of one case, open when the page is; the others are one press away. */
const OPEN_AT_FIRST = 3;

/** Places of one case, or of one finding, on a page, at most: as many as the server gives with their code. */
const MOST_PLACES = 100;

/** One row that opens: its name when closed, what it holds when open. */
export function Opens({ summary, children }: { summary: React.ReactNode; children: React.ReactNode }) {
  return (
    <details className="group rounded-lg border border-border-light">
      <summary className="flex cursor-pointer list-none items-start gap-2 rounded-lg px-3 py-2 text-sm text-text-primary hover:bg-card-hover [&::-webkit-details-marker]:hidden">
        <ChevronRight className="mt-0.5 h-4 w-4 shrink-0 text-text-secondary transition-transform group-open:rotate-90" aria-hidden="true" />
        <span className="min-w-0 flex-1 break-words">{summary}</span>
      </summary>
      <div className="space-y-3 border-t border-border-light p-3">{children}</div>
    </details>
  );
}

/** What the model said of a place it read. */
export function Reading({ reading }: { reading: FindingReading }) {
  return (
    <div className="text-sm text-text-secondary" data-testid="reading">
      <span className={clsx('mr-2 inline-block rounded-full border px-2 py-0.5 text-xs', VERDICT[reading.verdict].className)}>
        {VERDICT[reading.verdict].label}
      </span>{' '}
      <Inline text={reading.reason} />
      {reading.debate ? <DebateNote debate={reading.debate} /> : null}
    </div>
  );
}

/** Places with their code: the first open, each of the others a row that opens. */
export function Places({ places, readingOf }: { places: readonly PlaceWithCode[]; readingOf?: (place: PlaceWithCode) => FindingReading | undefined }) {
  const shown = (place: PlaceWithCode) => {
    const reading = readingOf?.(place);
    return (
      <>
        <CodeBlock place={place} />
        {reading && <><p className="sr-only">The model&apos;s reading of it:</p><Reading reading={reading} /></>}
      </>
    );
  };
  // A row for a place without code would open on nothing more than its name
  const listed = places.slice(0, MOST_PLACES);
  const open = listed.filter((p, i) => i < OPEN_AT_FIRST || !p.code);
  const rows = listed.filter((p, i) => i >= OPEN_AT_FIRST && p.code);
  return (
    <div className="space-y-3">
      {open.map((place, i) => <div key={`${placeName(place)}-${i}`} className="space-y-2">{shown(place)}</div>)}
      {rows.map((place, i) => <Opens key={`${placeName(place)}-${i}`} summary={<code className="text-xs wrap-anywhere">{placeName(place)}</code>}>{shown(place)}</Opens>)}
      {places.length > listed.length && <p className="text-xs text-text-secondary">and {plural(places.length - listed.length, 'more place')}</p>}
    </div>
  );
}

/** The cases of an opportunity, the most severe first. */
export function Cases({ cases, count, note, readings }: { cases: readonly OpportunityCase[]; count: number; note: string | null; readings: readonly FindingReading[] }) {
  const byPlace = new Map(readings.map((r) => [r.location, r]));
  const readingOf = (place: PlaceWithCode) => byPlace.get(`${place.file}:${place.start_line ?? ''}`);
  const body = (c: OpportunityCase) => (
    <>
      <Places places={c.locations} readingOf={readingOf} />
      {c.evidence.map((ev) => (
        <div key={ev.id} className="text-sm text-text-secondary">
          <p>{ev.description}</p>
          <EvidenceCommits evidence={ev} />
        </div>
      ))}
    </>
  );
  return (
    <div className="space-y-4" data-testid="cases">
      {note && <p className="text-xs text-text-secondary"><Inline text={note} /></p>}
      <ol className="space-y-4">
        {cases.slice(0, OPEN_AT_FIRST).map((c) => (
          <li key={c.finding_id} className="space-y-2">
            <p className="break-words text-sm text-text-primary"><Inline text={c.statement} /></p>
            {body(c)}
          </li>
        ))}
        {cases.length > OPEN_AT_FIRST && (
          <li>
            <ol className="space-y-2">
              {cases.slice(OPEN_AT_FIRST).map((c) => (
                <li key={c.finding_id}><Opens summary={<Inline text={c.statement} />}>{body(c)}</Opens></li>
              ))}
            </ol>
          </li>
        )}
      </ol>
      {count > cases.length && (
        <p className="text-xs text-text-secondary">The {cases.length} most severe of {plural(count, 'finding')}. The Findings page lists them all.</p>
      )}
    </div>
  );
}
