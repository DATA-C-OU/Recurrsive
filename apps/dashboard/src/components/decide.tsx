"use client";

/**
 * @module Decide
 *
 * What a person can decide on an opportunity, in the words and with the keys
 * every page uses, on one or on several; and the way back, said at the foot
 * of the page once it is decided.
 */

import { useEffect, useRef, useState } from 'react';
import { buttonClass } from '@/components/button-class';
import { inputClass } from '@/components/page';
import { undoDecisions, type Opportunity, type OpportunityStatus } from '@/lib/api';
import { dataChanged } from '@/lib/data-changed';
import { humanize, plural } from '@/lib/format';
import { say } from '@/lib/said';
import { sent, type Held } from '@/lib/sent';

/** What a person sees for each move, by where it starts: going back is said as going back. */
export function moveLabel(from: OpportunityStatus, to: OpportunityStatus): string {
  if (to === 'proposed') return from === 'accepted' ? 'Back to proposed' : 'Reopen';
  if (to === 'accepted') return from === 'proposed' ? 'Accept' : 'Back to accepted';
  if (to === 'in_progress') return from === 'implemented' ? 'Back to in progress' : 'Start work';
  if (to === 'implemented') return 'Mark fixed';
  if (to === 'rejected') return 'Reject…';
  if (to === 'archived') return 'Archive';
  return humanize(to);
}

/** The key of each move that goes on; going back has none: `u` undoes. */
export function moveKey(from: OpportunityStatus, to: OpportunityStatus): string | undefined {
  if (to === 'accepted') return from === 'proposed' ? 'a' : undefined;
  if (to === 'in_progress') return from === 'accepted' ? 's' : undefined;
  return { implemented: 'f', rejected: 'r', archived: 'e', proposed: undefined, validated: undefined }[to];
}

/** What a button says of its key, to whoever points at it and to a screen reader. */
export const keyShown = (key: string | undefined) => (key ? { 'aria-keyshortcuts': key, title: `Key: ${key}` } : {});

/** What was done, once it is. */
const DONE: Record<OpportunityStatus, string> = {
  proposed: 'Open again', accepted: 'Accepted', in_progress: 'Work started', implemented: 'Marked fixed', validated: 'Verified', rejected: 'Rejected', archived: 'Archived',
};

/**
 * Undo the latest decision on each. `then` hears of it, for a page that keeps
 * what it was told; every other page reads again.
 */
export async function takeBack(ids: readonly string[], then?: (undone: Opportunity[]) => void): Promise<void> {
  const { changed, refused } = await undoDecisions(ids);
  if (changed.length > 0) {
    then?.(changed);
    dataChanged();
  }
  const [first] = refused;
  if (first) throw new Error(refused.length === 1 ? first.message : `${plural(refused.length, 'of them', 'of them')}: ${first.message}`);
}

/** Say what was decided, with the way back. */
export function sayDecided(status: OpportunityStatus, decided: ReadonlyArray<Pick<Opportunity, 'id' | 'title'>>, refused: number, then?: (undone: Opportunity[]) => void): void {
  const [first] = decided;
  const what = decided.length === 1 ? first!.title : plural(decided.length, 'opportunity', 'opportunities');
  const left = refused > 0 ? `${plural(refused, 'other', 'others')} could not be.` : '';
  if (decided.length === 0) say({ text: 'Nothing was decided: none of them can be moved there from where it stands.' });
  else say({ text: `${DONE[status]}: ${what}.${left ? ` ${left}` : ''}`, undo: () => takeBack(decided.map((o) => o.id), then) });
}

/** The answer that says the rule was wrong here. */
const WRONG = 'wrong';

/** Why it is rejected, which says whether the rule was wrong. */
export function RejectForm({ saving, onReject, onCancel, children }: { saving: boolean; onReject: (falsePositive: boolean, reason: string) => void; onCancel: () => void; children?: React.ReactNode }) {
  const [falsePositive, setFalsePositive] = useState<boolean | null>(null);
  const [reason, setReason] = useState('');
  // Opened by a key it may be out of sight: the focus goes to its question, which brings it in; Escape leaves it
  const form = useRef<HTMLFormElement>(null);
  const leave = useRef(onCancel);
  useEffect(() => {
    leave.current = onCancel;
  });
  useEffect(() => {
    const at = form.current;
    at?.querySelector('input')?.focus();
    const onKeyDown = (e: KeyboardEvent) => e.key === 'Escape' && leave.current();
    at?.addEventListener('keydown', onKeyDown);
    return () => at?.removeEventListener('keydown', onKeyDown);
  }, []);
  function submit(held: Held) {
    const why = held('why');
    if (why !== '') onReject(why === WRONG, held('reason', setReason));
  }
  return (
    <form ref={form} onSubmit={(e) => sent(e, submit)} className="mt-3 space-y-3 rounded-lg border border-line bg-canvas/60 p-3">
      <fieldset className="space-y-1.5 text-sm">
        <legend className="mb-1 text-xs text-muted">Why reject it?</legend>
        <label className="flex items-start gap-2 text-ink">
          <input type="radio" name="why" value={WRONG} required checked={falsePositive === true} onChange={() => setFalsePositive(true)} className="mt-1" />
          <span>
            The finding is wrong here (false positive)
            <span className="block text-xs text-muted">Lowers this rule&apos;s confidence for the project.</span>
          </span>
        </label>
        <label className="flex items-start gap-2 text-ink">
          <input type="radio" name="why" value="real" required checked={falsePositive === false} onChange={() => setFalsePositive(false)} className="mt-1" />
          <span>
            It is real, but not worth doing
            <span className="block text-xs text-muted">The rule&apos;s confidence is unchanged.</span>
          </span>
        </label>
      </fieldset>
      <label className="block text-xs text-muted">
        <span className="mb-1 block">Reason (optional)</span>
        <input name="reason" value={reason} onChange={(e) => setReason(e.target.value)} maxLength={2000} placeholder="e.g. generated code; checked by hand" className={inputClass} />
      </label>
      <div className="flex flex-wrap items-center gap-2">
        <button type="submit" disabled={saving} className={buttonClass('danger', 'sm')}>
          {saving ? 'Saving…' : 'Reject'}
        </button>
        <button type="button" onClick={onCancel} className={buttonClass('secondary', 'sm')}>
          Cancel
        </button>
      </div>
      {children}
    </form>
  );
}
