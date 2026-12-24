'use client';

import { useCallback, useEffect, useId, useMemo, useRef, useState, type KeyboardEvent as KeyPress } from 'react';
import { useRouter } from 'next/navigation';
import { Search } from 'lucide-react';
import type { Entry, Search as Find } from '@/lib/search';

/** Whether a key pressed there is being written into something. */
const isWriting = (target: EventTarget | null): boolean => target instanceof HTMLElement && (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName));

type Index = { state: 'waiting' | 'failed' } | { state: 'here'; find: Find };

/** What is not here by then is said not to have come. */
const LONGEST_WAIT_MS = 15_000;

/** What the site has, and what looks through it: asked for together, by whoever opens the search and nobody else. */
async function load(): Promise<Find> {
  const [{ searchOf }, answer] = await Promise.all([import('@/lib/search'), fetch('/search.json', { signal: AbortSignal.timeout(LONGEST_WAIT_MS) })]);
  if (!answer.ok) throw new Error(`/search.json answered ${answer.status}`);
  const entries: Entry[] = await answer.json();
  return searchOf(entries);
}

/** Words with those that answered marked, from where each begins to its end. */
function Marked({ text, met }: { text: string; met: readonly string[] }) {
  if (met.length === 0) return text;
  const pieces = text.split(new RegExp(`(?<![a-z0-9])(${met.map((m) => m.replace(/[\\^$.*+?()[\]{}|/-]/g, '\\$&')).join('|')})(?![a-z0-9])`, 'i'));
  return pieces.map((piece, i) => (i % 2 === 1 ? <mark key={i}>{piece}</mark> : piece));
}

/**
 * The search of the site, on every page: `/` or Ctrl K opens it, the arrows
 * choose, Enter goes there. What it looks through is fetched when it is
 * first opened, from this site, and what is typed is sent nowhere.
 */
export function SiteSearch() {
  const router = useRouter();
  const dialog = useRef<HTMLDialogElement>(null);
  const [isOpen, setOpen] = useState(false);
  const [asked, setAsked] = useState('');
  const [chosen, setChosen] = useState(0);
  const [index, setIndex] = useState<Index>({ state: 'waiting' });
  const listId = useId();

  const open = useCallback(() => {
    dialog.current?.showModal();
    setOpen(true);
    setIndex((now) => (now.state === 'failed' ? { state: 'waiting' } : now));
  }, []);

  useEffect(() => {
    const onKey = (event: KeyboardEvent): void => {
      const isCtrlK = (event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k';
      if (!isCtrlK && (event.key !== '/' || event.ctrlKey || event.metaKey || event.altKey || isWriting(event.target))) return;
      event.preventDefault();
      if (!dialog.current?.open) open();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);

  useEffect(() => {
    if (!isOpen || index.state !== 'waiting') return;
    let isCurrent = true;
    load()
      .then((find) => { if (isCurrent) setIndex({ state: 'here', find }); })
      .catch(() => { if (isCurrent) setIndex({ state: 'failed' }); });
    return () => { isCurrent = false; };
  }, [isOpen, index.state]);

  const found = useMemo(() => (index.state === 'here' ? index.find(asked) : []), [index, asked]);
  const at = Math.min(chosen, found.length - 1);

  const goTo = (address: string): void => {
    dialog.current?.close();
    router.push(address);
  };
  const optionId = (i: number): string => `${listId}-${i}`;
  const onKeyDown = (event: KeyPress): void => {
    const step = event.key === 'ArrowDown' ? 1 : event.key === 'ArrowUp' ? -1 : 0;
    if (step !== 0 && found.length > 0) {
      event.preventDefault();
      const next = (at + step + found.length) % found.length;
      setChosen(next);
      document.getElementById(optionId(next))?.scrollIntoView({ block: 'nearest' });
    } else if (event.key === 'Enter' && found[at] && !event.nativeEvent.isComposing) {
      event.preventDefault();
      goTo(found[at].at);
    }
  };
  const said = index.state === 'failed' ? 'The search could not be loaded. Close it and open it again to retry.'
    : asked.trim() === '' ? 'Pages, rules, commands, API operations and MCP tools.'
      : index.state === 'waiting' ? 'Loading…'
        : found.length === 0 ? `Nothing on this site has “${asked.trim()}”.` : '';

  return (
    <>
      <button type="button" className="search-open" onClick={open} aria-keyshortcuts="/ Control+K">
        <Search size={16} aria-hidden="true" />
        <span>Search</span>
        <kbd aria-hidden="true">/</kbd>
      </button>
      <dialog
        ref={dialog}
        className="search"
        aria-label="Search the site"
        onClose={() => { setOpen(false); setAsked(''); setChosen(0); }}
        // A press outside the box closes it, as Escape does
        onClick={(event) => { if (event.target === dialog.current) dialog.current?.close(); }}
      >
        <div className="search-box">
          <div className="search-ask">
            <Search size={18} aria-hidden="true" />
            <input
              type="text"
              role="combobox"
              aria-label="Search the site"
              aria-expanded={found.length > 0}
              aria-controls={listId}
              aria-activedescendant={found[at] ? optionId(at) : undefined}
              aria-autocomplete="list"
              autoComplete="off"
              spellCheck={false}
              placeholder="Search the site"
              value={asked}
              onChange={(event) => { setAsked(event.target.value); setChosen(0); }}
              onKeyDown={onKeyDown}
            />
            <button type="button" className="search-close" onClick={() => dialog.current?.close()}>Close</button>
          </div>
          <div id={listId} role="listbox" aria-label="Found on the site" className="search-found">
            {found.map((f, i) => (
              // The field keeps the focus and has the keys; a press is the pointer's way to the same
              <button key={f.at} type="button" id={optionId(i)} role="option" aria-selected={i === at} tabIndex={-1} onMouseMove={() => i !== at && setChosen(i)} onClick={() => goTo(f.at)}>
                <span className="search-title"><b><Marked text={f.title} met={f.met} /></b>{f.page !== f.title && <small>{f.page}</small>}</span>
                <span className="search-around"><Marked text={f.around} met={f.met} /></span>
              </button>
            ))}
          </div>
          <p className="search-said" role="status">{said}</p>
        </div>
      </dialog>
    </>
  );
}
