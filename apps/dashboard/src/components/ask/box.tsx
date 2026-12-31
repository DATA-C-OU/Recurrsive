'use client';

/**
 * @module Ask box
 *
 * Where a question is written: Enter asks, Shift and Enter begins a line. On
 * a phone, whose keyboard has no other way to begin one, Enter does that and
 * the button asks. While an answer is made the button stops it.
 */

import { useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { ArrowUp, Square } from 'lucide-react';
import { sent, type Held } from '@/lib/sent';
import clsx from 'clsx';
import { useMediaQuery } from '@/lib/media';

/** As long as a question may be (the server refuses a longer one). */
const LONGEST = 4_000;

export function AskBox({ placeholder, onAsk, onStop, answering = false, large = false, takesFocus = false, beside }: {
  placeholder: string;
  /** Rejects when it could not be asked: what was written stays. */
  onAsk: (question: string) => Promise<void>;
  onStop?: () => void;
  answering?: boolean;
  /** Where it is what the page opens on. */
  large?: boolean;
  /** Whether it has the focus when it is drawn. */
  takesFocus?: boolean;
  /** What stands under the words, beside the button. */
  beside?: ReactNode;
}) {
  const [question, setQuestion] = useState('');
  const touched = useMediaQuery('(pointer: coarse)');
  const hint = useId();
  // A panel that is opened to ask in is where the next key goes
  const field = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    if (takesFocus) field.current?.focus({ preventScroll: true });
  }, [takesFocus]);
  const ready = question.trim() !== '' && !answering;

  // What the field holds is what is asked, whatever the button shows: it follows what this component heard
  async function ask(held: Held) {
    const written = held('question');
    if (answering || written.trim() === '') return;
    setQuestion('');
    try {
      await onAsk(written.trim());
    } catch {
      setQuestion((now) => now || written);
    }
  }

  function onKeyDown(e: KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key !== 'Enter' || e.shiftKey || e.nativeEvent.isComposing || touched) return;
    e.preventDefault();
    e.currentTarget.form?.requestSubmit();
  }

  return (
    <form
      onSubmit={(e) => sent(e, ask)}
      className={clsx('field-frame flex gap-2 rounded-2xl border border-field bg-input', beside ? 'flex-col' : 'items-end', large ? 'p-3' : 'p-2')}
    >
      <textarea
        ref={field}
        name="question"
        value={question}
        onChange={(e) => setQuestion(e.target.value)}
        onKeyDown={onKeyDown}
        placeholder={placeholder}
        aria-label={placeholder}
        aria-describedby={hint}
        maxLength={LONGEST}
        rows={large ? 2 : 1}
        // As high as what is written, to a third of the window
        className={clsx('max-h-[33dvh] min-w-0 flex-1 resize-none bg-transparent px-2 py-1.5 text-ink [field-sizing:content] placeholder:text-faint', large ? 'text-base' : 'text-sm max-sm:text-base')}
      />
      <span id={hint} className="sr-only">{touched ? '' : 'Enter asks, Shift and Enter begins a new line.'}</span>
      <div className={clsx('flex shrink-0 items-center gap-2', beside && 'justify-between')}>
        {beside}
        {answering && onStop ? (
          <button type="button" onClick={onStop} aria-label="Stop" title="Stop" className="flex h-9 w-9 items-center justify-center rounded-xl border border-edge bg-surface text-ink hover:bg-raised max-sm:h-11 max-sm:w-11">
            <Square className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
          </button>
        ) : (
          <button type="submit" disabled={!ready} aria-label="Ask" title="Ask" className="flex h-9 w-9 items-center justify-center rounded-xl bg-brand text-inverse hover:bg-brand-hover disabled:bg-fill-strong disabled:text-disabled max-sm:h-11 max-sm:w-11">
            <ArrowUp className="h-4 w-4" aria-hidden="true" />
          </button>
        )}
      </div>
    </form>
  );
}
