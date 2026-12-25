'use client';

/**
 * @module Conversation
 *
 * What was asked and answered, as the panel and the page of its own show it:
 * each thing looked up is named as it happens, a change is a card that does
 * nothing until it is pressed, and an answer that is not whole says why.
 */

import { useEffect, useRef, useState } from 'react';
import dynamic from 'next/dynamic';
import Link from 'next/link';
import clsx from 'clsx';
import { Check, Circle, CircleAlert, LoaderCircle } from 'lucide-react';
import { AskBox } from '@/components/ask/box';
import { buttonClass } from '@/components/button-class';
import { CopyButton } from '@/components/copy-button';
import { LoadingState } from '@/components/data-state';
import { More } from '@/components/opens';
import { useAssistant } from '@/hooks/useAssistant';
import type { AskAnswer, AskCard, AskStep } from '@/lib/api';
import { errorMessage } from '@/lib/api/client';
import { askNow, settle, stopNow, useAsked } from '@/lib/ask';
import { formatDateTime, plural } from '@/lib/format';
import { providerName } from '@/lib/model-provider';

// Read only where an answer is shown: no page carries it for a box nobody has asked in
const AnswerText = dynamic(() => import('@/components/ask/answer-text').then((m) => m.AnswerText));

function StepLine({ step }: { step: AskStep }) {
  const Icon = step.ok === null ? LoaderCircle : step.ok ? Check : CircleAlert;
  return (
    <li className="flex items-start gap-2 wrap-anywhere">
      <Icon className={`mt-0.5 h-3.5 w-3.5 shrink-0 ${step.ok === null ? 'animate-spin motion-reduce:animate-none' : step.ok ? 'text-success' : 'text-warning'}`} aria-hidden="true" />
      <span>{step.says}{step.ok === false && <span className="text-faint"> (could not be read)</span>}</span>
    </li>
  );
}

/** What was looked up: line by line while it happens, a line that opens once it has. */
function Steps({ steps, live }: { steps: readonly AskStep[]; live: boolean }) {
  if (steps.length === 0) return null;
  const list = <ul className="space-y-1 text-xs text-muted">{steps.map((s) => <StepLine key={s.id} step={s} />)}</ul>;
  return live ? list : <More summary={`Looked at ${plural(steps.length, 'thing')}`} className="text-xs">{list}</More>;
}

function CardView({ card }: { card: AskCard }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function take(what: 'press' | 'dismiss') {
    setBusy(true);
    setError(null);
    try {
      await settle(card, what);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  const waits = card.state === 'open' || card.state === 'failed';
  const head = card.state === 'done' ? `Done: ${card.says}` : card.state === 'dismissed' ? `Set aside: ${card.says}` : 'Nothing changes until you press';
  return (
    <section aria-label={card.says} className="space-y-3 rounded-xl border border-edge bg-surface p-4 text-sm">
      <p className="flex items-center gap-2 text-xs text-muted">
        {card.state === 'done' ? <Check className="h-4 w-4 text-success" aria-hidden="true" /> : <Circle className="h-3 w-3" aria-hidden="true" />}
        {head}
      </p>
      {card.about.length > 0 && (
        <ul className="space-y-1">
          {card.about.map((a) => <li key={a.page}><Link href={a.page} className="text-link">{a.title}</Link></li>)}
        </ul>
      )}
      {card.reason && <p className="text-muted wrap-anywhere">With the reason: {card.reason}</p>}
      {(card.why ?? error) && <p role="alert" className="text-danger wrap-anywhere">It could not be done: {error ?? card.why}</p>}
      {waits && (
        <div className="flex flex-wrap gap-2">
          <button type="button" disabled={busy} onClick={() => void take('press')} className={buttonClass(card.effect === 'removes' ? 'danger' : 'primary')}>{card.state === 'failed' ? `Try again: ${card.says}` : card.says}</button>
          <button type="button" disabled={busy} onClick={() => void take('dismiss')} className={buttonClass('secondary')}>Not now</button>
        </div>
      )}
    </section>
  );
}

function AnswerView({ answer, live = false }: { answer: AskAnswer; live?: boolean }) {
  return (
    <article aria-label="Answer" className="space-y-3" data-testid="answer">
      <Steps steps={answer.steps} live={live} />
      {answer.text && <AnswerText text={answer.text} />}
      {live && !answer.text && answer.steps.every((s) => s.ok !== null) && (
        <p className="flex items-center gap-2 text-xs text-muted"><LoaderCircle className="h-3.5 w-3.5 animate-spin motion-reduce:animate-none" aria-hidden="true" />Thinking…</p>
      )}
      {answer.why && <p className={`text-sm ${answer.unfinished === 'failed' ? 'text-danger' : 'text-muted'}`}>{answer.why}</p>}
      {answer.cards.map((card) => <CardView key={card.id} card={card} />)}
      {!live && answer.text && (
        <p className="flex items-center gap-3 text-xs text-faint">
          <span title={formatDateTime(answer.at)}>{answer.model ? `Written by ${answer.model}` : 'Written by a model'}</span>
          <CopyButton text={answer.text} name="the answer" className="inline-flex h-7 items-center rounded px-1.5 text-muted hover:bg-fill hover:text-ink" />
        </p>
      )}
    </article>
  );
}

/** Keeps the newest in sight while it is written, unless somebody scrolled up to read. */
function useInSight(what: unknown) {
  const end = useRef<HTMLDivElement>(null);
  const left = useRef(false);
  useEffect(() => {
    const at = end.current;
    if (!at) return;
    const seen = new IntersectionObserver(([entry]) => { left.current = entry ? !entry.isIntersecting : false; }, { rootMargin: '0px 0px 160px 0px' });
    seen.observe(at);
    return () => seen.disconnect();
  }, []);
  useEffect(() => {
    if (!left.current) end.current?.scrollIntoView({ block: 'nearest' });
  }, [what]);
  return end;
}

export function Conversation({ about, project, page, takesFocus = false, onPage = false }: {
  /** What a new one is about, in words: "this opportunity". */
  about: string;
  /** The project a new one is about, by its slug. */
  project?: string | undefined;
  /** The page it is asked from. */
  page?: string | undefined;
  takesFocus?: boolean;
  /** On a page of its own, which has its own margins and scrolls as a page does. */
  onPage?: boolean;
}) {
  const { messages, answering, error, loading } = useAsked();
  const assistant = useAssistant();
  const end = useInSight(answering ?? messages);
  const begun = messages.length > 0 || answering !== null;

  if (assistant && !assistant.answers) return <p className="p-4 text-sm text-muted">{assistant.why}</p>;
  return (
    <div className={clsx('flex flex-col', onPage ? begun && 'min-h-[calc(100dvh-14rem)]' : 'min-h-full')}>
      <div className={clsx('flex-1 space-y-6', onPage ? 'pb-6' : 'p-4')}>
        {loading && <LoadingState label="Reading the conversation…" />}
        {!begun && !loading && !error && (
          <p className="text-sm text-muted">Ask in your own words, in any language. It looks things up with your own rights, links to what it read, and changes nothing unless you press.</p>
        )}
        {messages.map((m) => (m.by === 'person' ? (
          <div key={m.id} className="flex justify-end">
            <p className="max-w-[85%] whitespace-pre-wrap rounded-2xl bg-fill-strong px-4 py-2.5 text-sm text-ink wrap-anywhere" title={formatDateTime(m.at)}><span className="sr-only">You asked: </span>{m.text}</p>
          </div>
        ) : <AnswerView key={m.id} answer={m} />))}
        {answering && <AnswerView answer={answering} live />}
        {error && <p role="alert" className="text-sm text-danger">{error}</p>}
        <div ref={end} />
      </div>
      {/* A screen reader hears that an answer is made and that it is there, not each piece of it */}
      <p role="status" className="sr-only">{answering ? 'Answering…' : messages.at(-1)?.by === 'assistant' ? 'Answered.' : ''}</p>
      <div className={clsx('sticky bottom-0 space-y-2 bg-canvas pb-4 pt-2', !onPage && 'px-4')}>
        <AskBox placeholder={begun ? 'Ask a follow-up' : `Ask about ${about}`} answering={answering !== null} onAsk={(question) => askNow(question, { project, page })} onStop={() => void stopNow()} takesFocus={takesFocus} />
        {assistant?.model && (
          <p className="text-xs text-faint">
            What you ask, and what is looked up for it, goes to {providerName(assistant.model.provider)} ({assistant.model.name}). A model can be wrong: open what it links to.
          </p>
        )}
      </div>
    </div>
  );
}
