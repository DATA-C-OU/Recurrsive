"use client";

/**
 * @module What was said
 *
 * Draws what the product says it did (`say`): read out by a screen reader,
 * gone after a while unless somebody is at it, and undone from here or with
 * `u`. While the server is away it says that, for as long as it is
 * (`lib/server-away.ts`). What can be undone can be undone where it was decided too, so nothing
 * is lost when this goes.
 */

import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { Loader2, X } from 'lucide-react';
import { usePathname } from 'next/navigation';
import { buttonClass } from '@/components/button-class';
import { errorMessage } from '@/lib/api/client';
import { projectRefOf } from '@/lib/project-selection';
import { useActions } from '@/hooks/useActions';
import { onSaid, say, whatWasSaid } from '@/lib/said';
import { NOT_ANSWERING, onServerBack, useServerAway } from '@/lib/server-away';

/** How long it stays when nobody is at it. */
const STAYS_MS = 10_000;

export function SaidBar() {
  const said = useSyncExternalStore(onSaid, whatWasSaid, () => null);
  const away = useServerAway();
  const bar = useRef<HTMLDivElement>(null);
  const [held, setHeld] = useState(false);
  const [undoing, setUndoing] = useState(false);

  useEffect(() => {
    if (!said || held || undoing) return;
    const timer = setTimeout(() => say(null), STAYS_MS);
    return () => clearTimeout(timer);
  }, [said, held, undoing]);

  // It is about the project it was done in: another project's page neither shows it nor undoes it
  const project = projectRefOf(usePathname());
  useEffect(() => () => say(null), [project]);

  useEffect(() => onServerBack(() => { if (!whatWasSaid()) say({ text: 'The server answers again.' }); }), []);

  // Somebody is at it, by pointer or by keyboard: it waits
  useEffect(() => {
    const at = bar.current;
    if (!at) return;
    const hold = () => setHeld(true);
    const letGo = () => setHeld(false);
    for (const e of ['pointerenter', 'focusin']) at.addEventListener(e, hold);
    for (const e of ['pointerleave', 'focusout']) at.addEventListener(e, letGo);
    return () => {
      for (const e of ['pointerenter', 'focusin']) at.removeEventListener(e, hold);
      for (const e of ['pointerleave', 'focusout']) at.removeEventListener(e, letGo);
      letGo();
    };
  }, [said]);

  const takeBack = said?.undo;
  async function undo() {
    if (!takeBack || undoing) return;
    setUndoing(true);
    try {
      await takeBack();
      say({ text: 'Undone.' });
    } catch (err) {
      say({ text: `Not undone: ${errorMessage(err)}` });
    } finally {
      setUndoing(false);
    }
  }
  useActions('page', 'Latest decision', takeBack ? [{ key: 'u', says: 'Undo it', run: () => void undo() }] : []);

  return (
    // The region is there before it says anything: a screen reader reads what changes in it
    <div role="status" className="pointer-events-none fixed inset-x-0 bottom-5 z-[65] flex flex-col items-center gap-2 px-4">
      {away && (
        <div className="pointer-events-auto flex max-w-xl items-center gap-3 rounded-xl border border-edge bg-overlay px-4 py-3 text-sm text-ink shadow-lg" data-testid="away">
          <Loader2 className="h-4 w-4 shrink-0 text-warning motion-safe:animate-spin" aria-hidden="true" />
          <span className="min-w-0 break-words">{NOT_ANSWERING} This page goes on by itself when it is back.</span>
        </div>
      )}
      {said && (
        <div
          ref={bar}
          className="pointer-events-auto flex max-w-xl items-center gap-3 rounded-xl border border-edge bg-overlay py-2 pl-4 pr-2 text-sm text-ink shadow-lg"
          data-testid="said"
        >
          <span className="min-w-0 break-words">{said.text}</span>
          {takeBack && <button type="button" disabled={undoing} onClick={() => void undo()} className={buttonClass('secondary', 'sm')}>{undoing ? 'Undoing…' : 'Undo'}</button>}
          <button type="button" onClick={() => say(null)} aria-label="Dismiss" className="flex h-8 w-8 items-center justify-center rounded-lg text-muted hover:bg-raised hover:text-ink">
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      )}
    </div>
  );
}
