/**
 * @module Callout
 *
 * Something a person should know before what follows, and why it stands out:
 * said by an icon and in words, with a tint behind them. The text is as easy
 * to read as any other: a paragraph in the color of a warning is not.
 */

import type { HTMLAttributes, ReactNode } from 'react';
import { CheckCircle2, Info, OctagonAlert, TriangleAlert, type LucideIcon } from 'lucide-react';
import clsx from 'clsx';
import { CopyButton } from '@/components/copy-button';
import { More } from '@/components/opens';

export type Tone = 'info' | 'success' | 'warning' | 'danger';

const LOOK: Record<Tone, { icon: LucideIcon; box: string; mark: string }> = {
  info: { icon: Info, box: 'border-info/25 bg-info/6', mark: 'text-info' },
  success: { icon: CheckCircle2, box: 'border-success/25 bg-success/6', mark: 'text-success' },
  warning: { icon: TriangleAlert, box: 'border-warning/30 bg-warning/7', mark: 'text-warning' },
  danger: { icon: OctagonAlert, box: 'border-danger/30 bg-danger/6', mark: 'text-danger' },
};

export function Callout({ tone, title, icon, spin = false, action, detail, className, children, ...rest }: Omit<HTMLAttributes<HTMLDivElement>, 'title'> & {
  tone: Tone;
  /** What it says, in one sentence; what follows explains it. */
  title?: ReactNode;
  /** Another icon than the tone's own; `spin` turns it, for something under way. */
  icon?: LucideIcon;
  spin?: boolean;
  /** What to press about it, at its end. */
  action?: ReactNode;
  /** What stands behind it, for whoever asks: closed until opened. */
  detail?: { summary: string; body: ReactNode };
}) {
  const look = LOOK[tone];
  const Icon = icon ?? look.icon;
  return (
    <div className={clsx('flex items-start gap-2.5 rounded-lg border px-3.5 py-2.5 text-sm text-ink', look.box, className)} {...rest}>
      <Icon className={clsx('mt-0.5 h-4 w-4 shrink-0', look.mark, spin && 'animate-spin')} aria-hidden="true" />
      {/* The words keep a line's worth of room: where what is pressed would leave them less (a phone), it goes under them */}
      <div className="flex min-w-0 flex-1 flex-wrap items-start gap-x-3 gap-y-2">
        <div className="min-w-0 flex-1 basis-64 break-words">
          {title && <p className="font-medium">{title}</p>}
          {children}
          {detail && <More summary={detail.summary} className="mt-0.5">{detail.body}</More>}
        </div>
        {action && <div className="shrink-0">{action}</div>}
      </div>
    </div>
  );
}

/** A secret or a link that is shown this once, with the button that copies it. */
export function ShownOnce({ title, text, name, children, ...rest }: Omit<HTMLAttributes<HTMLDivElement>, 'title'> & {
  title: ReactNode;
  text: string;
  /** What is copied, for the button's name: "the secret". */
  name: string;
}) {
  return (
    <Callout tone="success" role="status" title={title} {...rest}>
      {children}
      <div className="mt-2 flex items-center gap-2 rounded-md border border-line bg-surface py-1 pl-3 pr-1">
        <code className="min-w-0 flex-1 wrap-anywhere text-xs text-ink">{text}</code>
        <CopyButton text={text} name={name} />
      </div>
    </Callout>
  );
}

const TAG: Record<Tone | 'neutral', string> = {
  neutral: 'border-edge text-muted',
  info: 'border-info/25 bg-info/8 text-info',
  success: 'border-success/25 bg-success/8 text-success',
  warning: 'border-warning/30 bg-warning/8 text-warning',
  danger: 'border-danger/25 bg-danger/8 text-danger',
};

/** A state in a word or two, beside what it is the state of. */
export function Tag({ tone = 'neutral', className, children, ...rest }: HTMLAttributes<HTMLSpanElement> & { tone?: Tone | 'neutral' }) {
  return (
    <span className={clsx('inline-flex items-center whitespace-nowrap rounded-full border px-2 py-0.5 text-xs font-medium', TAG[tone], className)} {...rest}>
      {children}
    </span>
  );
}
