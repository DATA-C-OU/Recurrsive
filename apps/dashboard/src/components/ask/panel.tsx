'use client';

/**
 * @module Ask panel
 *
 * The assistant beside the page a person is on, told which page that is: it
 * stays while they walk through what it links to. On a wide window the page
 * makes room for it, on a narrower one it stands over the page's end, and on
 * a phone asking is a page of its own.
 */

import { useEffect, useRef } from 'react';
import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { Maximize2, SquarePen, X } from 'lucide-react';
import { Conversation } from '@/components/ask/conversation';
import { useActions } from '@/hooks/useActions';
import { useAssistant } from '@/hooks/useAssistant';
import { useKept } from '@/hooks/useKept';
import { startAnew, useAsked } from '@/lib/ask';
import { useAuth } from '@/lib/auth-context';
import { useMediaQuery } from '@/lib/media';
import { projectRefOf } from '@/lib/project-selection';
import { isPublicPage } from '@/lib/public-pages';

/** Below this a panel would hide the page it is about: asking is a page of its own there. */
const NO_ROOM = '(max-width: 819.98px)';

/** The page a question is asked from, as an address, and what it is about in words. */
export function askedFrom(pathname: string, selected: string | null): { page: string; about: string } {
  // An opportunity open beside its list is what "this" means there
  const page = selected && /^\/projects\/[^/]+\/opportunities$/.test(pathname) ? `${pathname}/${encodeURIComponent(selected)}` : pathname;
  const [, section, thing] = /^\/projects\/[^/]+(?:\/([^/]+))?(?:\/([^/]+))?/.exec(page) ?? [];
  const one = thing ? { opportunities: 'this opportunity', findings: 'this finding', 'system-map': 'this part of the code' }[section ?? ''] : undefined;
  return { page, about: one ?? (page.startsWith('/projects/') ? 'this project' : 'your projects') };
}

/** Whether the panel is open, and how it is opened and closed; on a phone it opens the page of its own. */
export function useAskPanel(): { open: boolean; offered: boolean; toggle: () => void; close: () => void } {
  const router = useRouter();
  const pathname = usePathname() ?? '/';
  const selected = useSearchParams()?.get('selected') ?? null;
  const [kept, keep] = useKept('ask', ['closed', 'open']);
  const noRoom = useMediaQuery(NO_ROOM);
  const offered = useAssistant()?.answers === true && pathname !== '/ask' && pathname !== '/';
  return {
    offered,
    open: offered && !noRoom && kept === 'open',
    toggle: () => (noRoom ? router.push(`/ask?from=${encodeURIComponent(askedFrom(pathname, selected).page)}`) : keep(kept === 'open' ? 'closed' : 'open')),
    close: () => keep('closed'),
  };
}

const TOOL = 'flex h-8 w-8 items-center justify-center rounded-lg text-muted hover:bg-fill hover:text-ink';

export function AskPanel() {
  const { user } = useAuth();
  const pathname = usePathname() ?? '/';
  const selected = useSearchParams()?.get('selected') ?? null;
  const { offered, open, toggle, close } = useAskPanel();
  const { id, title } = useAsked();
  const { page, about } = askedFrom(pathname, selected);
  const aside = useRef<HTMLElement>(null);

  // Whoever signs in next begins with nothing of what was asked before
  const who = user?.userId ?? null;
  const was = useRef(who);
  useEffect(() => {
    if (was.current !== who && was.current !== null) startAnew();
    was.current = who;
  }, [who]);

  useActions('anywhere', 'Anywhere', offered && user ? [{ key: 'q', says: open ? 'Close the assistant' : `Ask about ${about}`, run: toggle }] : []);
  const shown = open && user !== null && !isPublicPage(pathname);
  useEffect(() => {
    if (!shown) return;
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape' && !e.defaultPrevented && e.target instanceof Node && aside.current?.contains(e.target)) close();
    }
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [shown, close]);
  if (!shown) return null;
  return (
    <>
      <div className="w-[25rem] shrink-0 max-[1239.98px]:hidden" />
      <aside
        ref={aside}
        aria-label="Assistant"
        className="fixed inset-y-0 right-0 z-40 flex w-[25rem] flex-col border-l border-line bg-canvas max-[1239.98px]:shadow-lg"
      >
        <div className="flex h-14 shrink-0 items-center gap-1 border-b border-line pl-4 pr-3">
          <h2 className="min-w-0 flex-1 truncate text-sm text-muted" title={title ?? undefined}><span className="font-semibold text-ink">Ask</span>{title ? ` · ${title}` : ` about ${about}`}</h2>
          {id && <button type="button" onClick={startAnew} className={TOOL} aria-label="Begin a new conversation" title="Begin a new conversation"><SquarePen className="h-4 w-4" aria-hidden="true" /></button>}
          <Link href={id ? `/ask?conversation=${encodeURIComponent(id)}` : '/ask'} className={TOOL} aria-label="Open on its own page" title="Open on its own page"><Maximize2 className="h-4 w-4" aria-hidden="true" /></Link>
          <button type="button" onClick={close} className={TOOL} aria-label="Close" title="Close"><X className="h-4 w-4" aria-hidden="true" /></button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto">
          <Conversation about={about} project={projectRefOf(pathname) ?? undefined} page={page} takesFocus />
        </div>
      </aside>
    </>
  );
}
