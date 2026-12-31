"use client";

/**
 * @module Cases
 *
 * What is wrong, and where: each finding of an opportunity's rule, with the
 * code it points at, the commits it counted and what the model read there.
 * The first is open; each of the others is one line, its place and the code
 * there, that opens where it is; `all` opens every one of them.
 */

import type { ReactNode } from 'react';
import { CodeBlock, placeCount, placeName, PlaceText } from '@/components/code-block';
import { SeverityBadge } from '@/components/category-badge';
import { DebateNote } from '@/components/debate-note';
import { Tag } from '@/components/callout';
import { EvidenceCommits } from '@/components/evidence-commits';
import { useFew } from '@/components/few';
import { Inline } from '@/components/inline';
import { Opens, Rows } from '@/components/opens';
import { VERDICT } from '@/components/verdict';
import type { FindingReading, OpportunityCase, PlaceWithCode, WayStep } from '@/lib/api';
import { plural } from '@/lib/format';

/** Rows listed before the others are one press away. */
const ROWS_SHOWN = 6;

/** Places of one case, or of one finding, on a page, at most: as many as the server gives with their code. */
const MOST_PLACES = 100;

/** What the model said of a place it read. */
export function Reading({ reading }: { reading: FindingReading }) {
  return (
    <div className="text-sm text-muted" data-testid="reading">
      <Tag tone={VERDICT[reading.verdict].tone} className="mr-2">{VERDICT[reading.verdict].label}</Tag>{' '}
      <Inline text={reading.reason} />
      {reading.debate ? <DebateNote debate={reading.debate} /> : null}
    </div>
  );
}

/** A place on one line: its name, how severe it is where that differs, and the line of code it points at; `otherwise` where no line is kept. */
function PlaceLine({ place, more = 0, severity = place.severity, otherwise }: { place: PlaceWithCode; more?: number; severity?: PlaceWithCode['severity']; otherwise?: ReactNode }) {
  const line = place.code?.lines.find((l) => l.n === place.start_line)?.text.trim();
  return (
    <span className="flex flex-wrap items-baseline gap-x-3">
      <code className="max-w-full text-xs wrap-anywhere">
        <PlaceText name={placeName(place)} />
        {more > 0 && <span className="font-sans text-muted"> and {plural(more, 'more place')}</span>}
      </code>
      {severity && <SeverityBadge severity={severity} />}
      {line
        ? <code className="min-w-0 flex-1 basis-56 truncate text-xs text-muted">{line}</code>
        : otherwise && <span className="min-w-0 flex-1 basis-56 truncate text-xs text-muted">{otherwise}</span>}
    </span>
  );
}

/** How a place is reached, a step a line: what happens there, where, and the line itself. It ends at the code under it. */
function Way({ way }: { way: readonly WayStep[] }) {
  return (
    <div className="space-y-1.5 text-sm" data-testid="way">
      <p className="text-muted">How it is reached:</p>
      <ol className="list-decimal space-y-1.5 pl-5 marker:text-xs marker:text-muted">
        {way.map((step, i) => {
          const at = `${step.file}:${step.start_line}`;
          return (
            <li key={`${at}-${i}`}>
              <span className="flex flex-wrap items-baseline gap-x-3">
                <code className="text-xs font-semibold wrap-anywhere text-ink">{step.says}</code>
                {step.url
                  ? <a href={step.url} target="_blank" rel="noopener noreferrer" className="font-mono text-xs wrap-anywhere text-link"><PlaceText name={at} /></a>
                  : <code className="text-xs wrap-anywhere text-muted"><PlaceText name={at} /></code>}
              </span>
              {step.text && <code className="block truncate text-xs text-muted">{step.text}</code>}
            </li>
          );
        })}
      </ol>
    </div>
  );
}

/** Places with their code: the first open, or `all`; each of the others a row that opens. */
export function Places({ places, readingOf, all = false }: { places: readonly PlaceWithCode[]; readingOf?: (place: PlaceWithCode) => FindingReading | undefined; all?: boolean }) {
  const shown = (place: PlaceWithCode) => {
    const reading = readingOf?.(place);
    return (
      <>
        {place.way && place.way.length > 0 && <Way way={place.way} />}
        <CodeBlock place={place} />
        {place.beside && (
          <div className="space-y-1.5" data-testid="beside">
            <p className="text-sm text-muted">Beside it, {place.beside.says}:</p>
            <CodeBlock place={place.beside} />
          </div>
        )}
        {reading && <><p className="sr-only">The model&apos;s reading of it:</p><Reading reading={reading} /></>}
      </>
    );
  };
  // A row for a place without code would open on nothing more than its name
  const listed = places.slice(0, MOST_PLACES);
  const open = listed.filter((p, i) => all || i === 0 || !p.code);
  const rows = useFew(listed.filter((p) => !open.includes(p)), ROWS_SHOWN);
  return (
    <div className="space-y-3">
      {open.map((place, i) => <div key={`${placeName(place)}-${i}`} className="space-y-2">{shown(place)}</div>)}
      {rows.shown.length > 0 && (
        <Rows>
          {rows.shown.map((place, i) => <Opens key={`${placeName(place)}-${i}`} summary={<PlaceLine place={place} />}>{shown(place)}</Opens>)}
        </Rows>
      )}
      {rows.more}
      {places.length > listed.length && <p className="text-xs text-muted">and {plural(placeCount(places.slice(MOST_PLACES)), 'more place')}</p>}
    </div>
  );
}

/** Whether some of these cases show their code only once they are opened. */
export function someClosed(cases: readonly OpportunityCase[]): boolean {
  return cases.length > 1 || cases.some((c) => c.locations.slice(1).some((l) => l.code));
}

/** The cases of an opportunity, the most severe first: the first open, or `all`. */
export function Cases({ cases, count, note, readings, all = false, beneath }: {
  cases: readonly OpportunityCase[];
  count: number;
  note: string | null;
  readings: readonly FindingReading[];
  all?: boolean;
  /** What stands under a case's code. */
  beneath?: (c: OpportunityCase, first: boolean) => ReactNode;
}) {
  const byPlace = new Map(readings.map((r) => [r.location, r]));
  const readingOf = (place: PlaceWithCode) => byPlace.get(`${place.file}:${place.start_line ?? ''}`);
  const body = (c: OpportunityCase) => (
    <>
      <p className="break-words text-sm text-ink">
        {c.added && <Tag tone="warning" className="mr-2" title="The code added this since the opportunity was first found: what was there does not fail the gate, this does.">Added</Tag>}
        <Inline text={c.statement} />
      </p>
      <Places places={c.locations} readingOf={readingOf} all={all} />
      {c.evidence.map((ev) => (
        <div key={ev.id} className="text-sm text-muted">
          <p>{ev.description}</p>
          <EvidenceCommits evidence={ev} />
        </div>
      ))}
      {beneath?.(c, c === cases[0])}
    </>
  );
  const open = all ? cases : cases.slice(0, 1);
  // Closed, a case says how severe it is where they are not all alike: which of them to open
  const alike = cases.every((c) => c.severity === cases[0]?.severity);
  const rows = useFew(cases.slice(open.length), ROWS_SHOWN);
  return (
    <div className="space-y-4" data-testid="cases">
      {note && <p className="text-xs text-muted"><Inline text={note} /></p>}
      <ol className="space-y-4">
        {open.map((c) => <li key={c.finding_id} className="space-y-2">{body(c)}</li>)}
      </ol>
      {rows.shown.length > 0 && (
        <Rows>
          {rows.shown.map((c) => {
            const [first] = c.locations;
            const statement = <Inline text={c.statement} />;
            return (
              <Opens key={c.finding_id} summary={first ? <PlaceLine place={first} more={placeCount(c.locations) - 1} severity={alike ? first.severity : c.severity} otherwise={statement} /> : statement}>{body(c)}</Opens>
            );
          })}
        </Rows>
      )}
      {rows.more}
      {count > cases.length && (
        <p className="text-xs text-muted">The {cases.length} most severe of {plural(count, 'finding')}. The Findings page lists them all.</p>
      )}
    </div>
  );
}
