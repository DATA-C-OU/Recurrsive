'use client';

/**
 * @module Filter bar
 *
 * What a list shows, asked the same way above every list: by a word, by
 * pressing a count ("Critical 4": how many there are, and the way to them),
 * and by what else it can be asked for, in a panel one press away. What is in
 * force from the panel stands under it by name, each taken off with a press,
 * so that a list that is short says why.
 */

import { useEffect, useRef, useState, type ReactNode } from 'react';
import clsx from 'clsx';
import { ListFilter, Search, X } from 'lucide-react';
import { buttonClass } from '@/components/button-class';
import { SeverityDot } from '@/components/category-badge';
import { Popover } from '@/components/popover';
import { formatCount } from '@/lib/format';

export interface Choice {
  value: string;
  label: string;
  /** How many the list would hold with it, the rest of the filter kept. */
  count?: number;
}

/** One thing a list can be asked by. */
export interface FilterBy {
  /** "Category". */
  name: string;
  value: string;
  onChange: (value: string) => void;
  choices: readonly Choice[];
  /** What not choosing is called: "All" unless it says otherwise. */
  all?: string;
  /** How many the list holds when nothing is chosen. */
  total?: number;
  /** What is in force when nobody asked: '' (all) unless it says otherwise. */
  rest?: string;
}

/** How many of these there are of each. */
export function countedBy<T>(of: readonly T[], key: (one: T) => string): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const one of of) counts[key(one)] = (counts[key(one)] ?? 0) + 1;
  return counts;
}

/** The list's own severities, the gravest first; those it has none of are left out, but for the one in force. */
export function bySeverity(value: string, onChange: (value: string) => void, counts: Readonly<Record<string, number>> | undefined): FilterBy {
  const choices = (['critical', 'high', 'medium', 'low', 'info'] as const)
    .map((s) => ({ value: s, label: `${s[0]!.toUpperCase()}${s.slice(1)}`, count: counts?.[s] ?? 0 }))
    .filter((c) => c.count > 0 || c.value === value);
  return { name: 'Severity', value, onChange, choices, ...(counts ? { total: Object.values(counts).reduce((n, c) => n + c, 0) } : {}) };
}

const COUNTED = 'inline-flex shrink-0 items-center gap-1.5 rounded-full border border-edge bg-surface px-3 py-1.5 text-xs font-medium text-ink hover:bg-raised aria-pressed:border-brand/40 aria-pressed:bg-brand/10 aria-pressed:text-brand';

/** Each value with how many there are of it, to be pressed; on a phone one row that is moved sideways. */
function Counted({ by }: { by: FilterBy }) {
  const all: Choice = { value: '', label: by.all ?? 'All', ...(by.total !== undefined ? { count: by.total } : {}) };
  return (
    <div role="group" aria-label={by.name} className="sideways flex min-w-0 items-center gap-1.5">
      {[all, ...by.choices].map((c) => (
        <button key={c.value} type="button" aria-pressed={by.value === c.value} onClick={() => by.onChange(c.value)} className={COUNTED}>
          {by.name === 'Severity' && c.value !== '' && <SeverityDot severity={c.value} />}
          {c.label}{' '}
          {c.count !== undefined && <span className={clsx('tabular-nums', by.value !== c.value && 'text-muted')}>{formatCount(c.count)}</span>}
        </button>
      ))}
    </div>
  );
}

const FIELD = 'w-full rounded-lg border border-field bg-input px-2.5 py-2 text-sm text-ink';

/** One of a few values, in the panel. */
function Chosen({ by }: { by: FilterBy }) {
  // A value the address names is offered even when the list has none of it: what is in force is always what is shown
  const known = by.value === '' || by.choices.some((c) => c.value === by.value);
  return (
    <label className="block text-xs text-muted">
      <span className="mb-1 block">{by.name}</span>
      <select value={by.value} onChange={(e) => by.onChange(e.target.value)} className={FIELD}>
        <option value="">{by.all ?? 'All'}</option>
        {!known && <option value={by.value}>{by.value}</option>}
        {by.choices.map((c) => <option key={c.value} value={c.value}>{c.label}{c.count !== undefined ? ` (${formatCount(c.count)})` : ''}</option>)}
      </select>
    </label>
  );
}

export interface SearchBy {
  /** "Search findings by path". */
  name: string;
  value: string;
  onChange: (value: string) => void;
  /** Where the server is asked for each: how long to wait for the next letter, in milliseconds. */
  wait?: number;
}

/** The word a list is searched by: asked as it is typed, after a pause where that asks the server; Enter asks at once. */
function SearchField({ by: { name, value, onChange, wait = 0 } }: { by: SearchBy }) {
  const [typed, setTyped] = useState(value);
  const asked = useRef(value);
  const later = useRef<ReturnType<typeof setTimeout>>(undefined);
  // Changed from elsewhere (taken off, or the address): the field follows
  useEffect(() => {
    if (value === asked.current) return;
    asked.current = value;
    setTyped(value);
  }, [value]);
  useEffect(() => () => clearTimeout(later.current), []);
  function ask(text: string) {
    clearTimeout(later.current);
    asked.current = text;
    onChange(text);
  }
  return (
    <label className="field-frame flex min-w-0 flex-1 basis-56 items-center gap-2 rounded-lg border border-field bg-input px-3 py-2 focus-within:ring-1 focus-within:ring-brand @3xl/page:max-w-sm">
      <Search className="h-4 w-4 shrink-0 text-muted" aria-hidden="true" />
      <span className="sr-only">{name}</span>
      <input
        type="search"
        value={typed}
        placeholder={`${name}…`}
        onChange={(e) => {
          const { value: text } = e.target;
          setTyped(text);
          clearTimeout(later.current);
          if (wait === 0) ask(text);
          else later.current = setTimeout(() => ask(text.trim()), wait);
        }}
        onKeyDown={(e) => { if (e.key === 'Enter') ask(typed.trim()); }}
        className="min-w-0 flex-1 bg-transparent text-sm text-ink placeholder:text-muted"
      />
    </label>
  );
}

/** Something in force, said by its name, and the press that takes it off. */
function InForce({ says, onClear }: { says: string; onClear: () => void }) {
  return (
    <button type="button" onClick={onClear} title="Take this filter off" className="inline-flex max-w-full items-center gap-1.5 rounded-full border border-brand/40 bg-brand/10 py-1 pl-3 pr-2 text-xs font-medium text-brand hover:bg-brand/15">
      <span className="min-w-0 wrap-anywhere">{says}</span>
      <X className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
      <span className="sr-only">: take this filter off</span>
    </button>
  );
}

export function FilterBar({ search, by, more = [], also = [], children }: {
  search?: SearchBy;
  /** What people ask by most, with its counts in sight. */
  by?: FilterBy;
  /** What else it can be asked by, in the panel. */
  more?: readonly FilterBy[];
  /** What is in force and was asked for elsewhere (a link that led here): said, and taken off. */
  also?: ReadonlyArray<{ says: string; onClear: () => void }>;
  /** Said at the end: how many of how many, or that the list is being read. */
  children?: ReactNode;
}) {
  const set = more.filter((f) => f.value !== (f.rest ?? ''));
  const says = (f: FilterBy): string => `${f.name}: ${f.value === '' ? f.all ?? 'All' : f.choices.find((c) => c.value === f.value)?.label ?? f.value}`;
  const inForce = [...set.map((f) => ({ says: says(f), onClear: () => f.onChange(f.rest ?? '') })), ...also];
  return (
    <div className="space-y-2.5" data-testid="filter-bar">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2.5">
        {(search || more.length > 0) && (
          <div className="flex min-w-0 flex-1 basis-72 items-center gap-2 @3xl/page:flex-none @3xl/page:basis-96">
            {search && <SearchField by={search} />}
            {more.length > 0 && (
              <Popover
                label="Filter the list"
                className={clsx(buttonClass('secondary'), 'shrink-0')}
                summary={<><ListFilter className="h-4 w-4" aria-hidden="true" />Filter{' '}{set.length > 0 && <span className="tabular-nums text-brand">{formatCount(set.length)}</span>}</>}
              >
                <div className="space-y-3 p-4">
                  {more.map((f) => <Chosen key={f.name} by={f} />)}
                  {set.length > 0 && <button type="button" onClick={() => { for (const f of set) f.onChange(f.rest ?? ''); }} className={buttonClass('secondary', 'sm')}>Take all off</button>}
                </div>
              </Popover>
            )}
          </div>
        )}
        {by && <Counted by={by} />}
        {children}
      </div>
      {inForce.length > 0 && (
        <div role="group" aria-label="Filters in force" className="flex flex-wrap items-center gap-1.5">
          {inForce.map((f) => <InForce key={f.says} {...f} />)}
        </div>
      )}
    </div>
  );
}
