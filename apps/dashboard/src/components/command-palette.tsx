"use client";

/**
 * @module Command palette
 *
 * One place to find anything and do anything: what can be done on the page
 * that is open (`useActions`), every page, every project, and what a search
 * finds in the project (its opportunities, findings and code). The ARIA
 * combobox + listbox pattern in a `Dialog`: the focus stays in the input,
 * ↑/↓ move the active option, Enter takes it.
 */

import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { useRouter } from 'next/navigation';
import { ChevronRight, FolderGit2, MessageCircleQuestionMark, Search, Zap } from 'lucide-react';
import clsx from 'clsx';
import { Dialog } from '@/components/dialog';
import { Kbd } from '@/components/kbd';
import { KIND_NAME, resultPath, ResultRow } from '@/components/search-result';
import { useApi } from '@/hooks/useApi';
import { useActionGroups } from '@/hooks/useActions';
import { readsAsAsked, useAskIt } from '@/hooks/useAskIt';
import { searchAll } from '@/lib/api';
import { errorMessage } from '@/lib/api/client';
import { useAuth } from '@/lib/auth-context';
import { navFor, projectNavFor } from '@/lib/navigation';
import { usePersonal } from '@/lib/personal';
import { useProjects } from '@/lib/projects-context';

/** A row that can be taken. */
interface Option {
  key: string;
  row: ReactNode;
  take: () => void;
}

interface Section {
  name: string;
  options: Option[];
}

/** A row whose words are known before anything is asked of the server. */
interface Known extends Option {
  label: string;
  /** Other words it is found by. */
  words?: readonly string[] | undefined;
}

/** How closely words hold a query: its own name, a name that begins with it, one that holds it, found by another word, not at all. */
export function closeness(query: string, label: string, words: readonly string[] = []): number {
  const [q, name] = [query.trim().toLowerCase(), label.toLowerCase()];
  if (name === q) return 4;
  if (name.startsWith(q)) return 3;
  const terms = q.split(/\s+/);
  if (terms.every((t) => name.includes(t))) return 2;
  const all = [name, ...words].join(' ').toLowerCase();
  return terms.every((t) => all.includes(t)) ? 1 : 0;
}

/** The sections that hold the query, the closest first, in each the closest first; as they are when nothing is asked. */
function matching(sections: ReadonlyArray<{ name: string; options: readonly Known[] }>, query: string): Section[] {
  if (!query.trim()) return sections.filter((s) => s.options.length > 0).map((s) => ({ name: s.name, options: [...s.options] }));
  return sections
    .map(({ name, options }) => {
      const found = options.map((o) => ({ o, near: closeness(query, o.label, [...(o.words ?? []), name]) })).filter(({ near }) => near > 0).sort((a, b) => b.near - a.near);
      return { name, options: found.map(({ o }) => o), near: found[0]?.near ?? 0 };
    })
    .filter((s) => s.options.length > 0)
    .sort((a, b) => b.near - a.near);
}

/** Found in the project, of each kind, at most: the page of all results has the rest. */
const OF_A_KIND = 5;
/** How long nobody types before the server is asked. */
const PAUSE_MS = 150;

/** A value once it has not changed for a while. */
function useSettled(value: string): string {
  const [settled, setSettled] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setSettled(value), PAUSE_MS);
    return () => clearTimeout(timer);
  }, [value]);
  return settled;
}

const plain = (icon: ReactNode, text: string, end?: ReactNode) => (
  <>
    {icon}
    <span className="min-w-0 flex-1 truncate">{text}</span>
    {end}
  </>
);

/** What can be taken before anything is asked of the server: what can be done here, then where to go, the nearest first, then what can be done anywhere. */
function useKnown(answers: boolean): ReadonlyArray<{ name: string; options: Known[] }> {
  const personal = usePersonal();
  const router = useRouter();
  const { user } = useAuth();
  const { projects, current } = useProjects();
  const groups = useActionGroups();
  return useMemo(() => {
    const go = (href: string) => () => router.push(href);
    const pages = (s: ReturnType<typeof navFor>[number]) => ({
      name: s.label,
      options: s.items.map((i): Known => ({ key: i.href, label: i.label, words: i.keywords, take: go(i.href), row: plain(<i.icon className="h-4 w-4 shrink-0 text-muted" aria-hidden="true" />, i.label) })),
    });
    const act = (g: (typeof groups)[number]) => ({
      name: g.name,
      options: g.actions
        // What opens this is not offered in it, nor what is done over and over by its key
        .filter((a) => a.key !== '/' && !a.repeats)
        .map((a): Known => ({ key: `${g.name} ${a.says}`, label: a.says, take: a.run, row: plain(<Zap className="h-4 w-4 shrink-0 text-muted" aria-hidden="true" />, a.says, a.key && <Kbd>{a.key}</Kbd>) })),
    });
    const others = (projects ?? []).filter((p) => p.id !== current?.id);
    return [
      ...groups.filter((g) => g.scope !== 'anywhere').map(act),
      ...(current ? projectNavFor(current.slug, current.name) : []).map(pages),
      {
        name: current ? 'Other projects' : 'Projects',
        options: others.map((p): Known => ({ key: p.id, label: p.name, words: [p.slug, p.repository], take: go(`/projects/${encodeURIComponent(p.slug)}`), row: plain(<FolderGit2 className="h-4 w-4 shrink-0 text-muted" aria-hidden="true" />, p.name) })),
      },
      ...navFor(user?.role, { answers, personal }).map(pages),
      ...groups.filter((g) => g.scope === 'anywhere').map(act),
    ];
  }, [groups, projects, current, user?.role, router, answers, personal]);
}

/**
 * What the project that is open has with what is typed, a section a kind, the
 * closest kind first: a file asked for by its name before what only mentions
 * it. What was found for what was typed before stays until the next is found:
 * the list does not blink.
 */
function useFound(typed: string): { sections: Section[]; waiting: boolean; error: Error | null } {
  const router = useRouter();
  const { current } = useProjects();
  const asked = useSettled(typed);
  const found = useApi(() => searchAll(asked, { limit: OF_A_KIND }), [asked], { enabled: current != null && asked.length > 1 });
  if (!current || typed.length < 2) return { sections: [], waiting: false, error: found.error };

  const base = `/projects/${encodeURIComponent(current.slug)}`;
  const results = found.data ?? [];
  const waiting = found.loading || asked !== typed;
  const sections = [...new Set(results.map((r) => r.type))].map((type): Section => ({
    name: KIND_NAME[type],
    options: results.filter((r) => r.type === type).map((r) => ({ key: r.id, take: () => router.push(`${base}${resultPath(r)}`), row: <ResultRow result={r} /> })),
  }));
  if (waiting || results.length > 0) {
    const all = `${base}/search?q=${encodeURIComponent(typed)}`;
    sections.push({ name: 'Search', options: [{ key: 'all', take: () => router.push(all), row: plain(<Search className="h-4 w-4 shrink-0 text-muted" aria-hidden="true" />, `Everything in ${current.name} with “${typed}”`, <ChevronRight className="h-4 w-4 shrink-0 text-muted" aria-hidden="true" />) }] });
  }
  return { sections, waiting, error: found.error };
}

export function CommandPalette({ onClose }: { onClose: () => void }) {
  const { current } = useProjects();
  const askIt = useAskIt();
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const listId = useId();
  const list = useRef<HTMLDivElement>(null);

  const typed = query.trim();
  const known = useKnown(askIt !== null);
  const { sections: found, waiting, error } = useFound(typed);
  const sections = [...matching(known, query), ...found];
  if (askIt && typed.length > 1) {
    // What is typed can be asked as it stands: first when it reads as a question, last when it reads as a name
    sections[readsAsAsked(typed) ? 'unshift' : 'push']({ name: 'Ask', options: [{ key: 'ask', take: () => askIt(typed), row: plain(<MessageCircleQuestionMark className="h-4 w-4 shrink-0 text-muted" aria-hidden="true" />, `Ask “${typed}”`) }] });
  }
  const options = sections.flatMap((s) => s.options);
  const at = Math.min(active, Math.max(options.length - 1, 0));

  function take(option: Option | undefined) {
    if (!option) return;
    onClose();
    option.take();
  }

  function move(step: 1 | -1) {
    if (options.length === 0) return;
    const next = (at + step + options.length) % options.length;
    setActive(next);
    list.current?.querySelectorAll('[role="option"]')[next]?.scrollIntoView({ block: 'nearest' });
  }

  function onKeyDown(e: KeyboardEvent<HTMLInputElement>) {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') move(e.key === 'ArrowDown' ? 1 : -1);
    else if (e.key === 'Enter' && !e.nativeEvent.isComposing) take(options[at]);
    else return;
    e.preventDefault();
  }

  const optionId = (i: number) => `${listId}-${i}`;
  return (
    <Dialog label="Search or go to" onClose={onClose}>
      <div className="field-frame flex items-center gap-3 border-b border-line px-4 py-3">
        <Search className="h-4 w-4 shrink-0 text-muted" aria-hidden="true" />
        <input
          type="text"
          role="combobox"
          aria-expanded="true"
          aria-controls={listId}
          aria-autocomplete="list"
          aria-activedescendant={options.length ? optionId(at) : undefined}
          aria-label={current ? `Search ${current.name}, go to a page, or do something` : 'Go to a project or a page, or do something'}
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setActive(0);
          }}
          placeholder={current ? `Search ${current.name}, go to a page, or do something` : 'Go to a project or a page, or do something'}
          onKeyDown={onKeyDown}
          className="min-w-0 flex-1 bg-transparent text-sm text-ink placeholder:text-muted"
        />
        <Kbd>Esc</Kbd>
      </div>
      <p role="status" className="sr-only">{typed ? (waiting ? 'Searching…' : `${options.length} to choose from`) : ''}</p>
      <div ref={list} id={listId} role="listbox" aria-label="Results" className="max-h-[min(26rem,55vh)] overflow-y-auto py-2">
        {sections.map((section, s) => (
          <div key={section.name} role="group" aria-label={section.name} className="pb-1">
            <div className="px-4 py-1.5 text-xs font-medium text-muted" aria-hidden="true">{section.name}</div>
            {section.options.map((option, o) => {
              const i = sections.slice(0, s).reduce((n, before) => n + before.options.length, o);
              return (
                <button
                  key={option.key}
                  type="button"
                  id={optionId(i)}
                  role="option"
                  aria-selected={i === at}
                  tabIndex={-1}
                  onClick={() => take(option)}
                  onMouseMove={() => i !== at && setActive(i)}
                  className={clsx('flex w-full items-center gap-3 px-4 py-2 text-left text-sm text-ink', i === at && 'bg-fill-strong')}
                >
                  {option.row}
                </button>
              );
            })}
          </div>
        ))}
        {options.length === 0 && !error && (
          <p className="px-4 py-8 text-center text-sm text-muted">{current ? `Nothing in ${current.name} has “${typed}”, and no page is called that.` : `Nothing here is called “${typed}”. Open a project to search in it.`}</p>
        )}
        {error && <p role="alert" className="px-4 py-2 text-sm text-danger">The project could not be searched: {errorMessage(error)}</p>}
      </div>
    </Dialog>
  );
}
