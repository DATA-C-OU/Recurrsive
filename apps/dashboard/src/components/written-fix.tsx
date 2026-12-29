"use client";

/**
 * @module Written fix
 *
 * A fix of one case, under the code it is of: asked for by a press, written
 * by the language model the server has, and proven by the rules on a copy of
 * the project. What is shown is what the rules said, never the model alone:
 * a change they did not prove is said to be one. It is a change to read and
 * to make: nothing happens in the repository.
 */

import { useState, type ReactNode } from 'react';
import Link from 'next/link';
import { Download, Loader2, WandSparkles } from 'lucide-react';
import { buttonClass } from '@/components/button-class';
import { Callout, Tag } from '@/components/callout';
import { ChangedFile, filesOfDiff } from '@/components/changed-file';
import { CopyButton } from '@/components/copy-button';
import { Inline } from '@/components/inline';
import { More } from '@/components/opens';
import { useActions } from '@/hooks/useActions';
import { askForFix, type FixAsked, type OpportunityFixes, type WrittenFix as AFix } from '@/lib/api';
import { errorMessage } from '@/lib/api/client';
import { useAuth } from '@/lib/auth-context';
import { hasRole } from '@/lib/navigation';
import { formatDateTime, plural, timeAgo } from '@/lib/format';
import { useProjectHref } from '@/lib/projects-context';

/** What is being done, as whoever waits for it reads it. */
function doing(stage: FixAsked['stage']): string {
  if (stage?.is === 'writing') return stage.answer > 1 ? 'The rules refused that change. The model writes another…' : 'The model writes a change…';
  if (stage?.is === 'looking') return 'Looking at how the rest of the project does it…';
  return stage?.is === 'proving' ? 'The rules read the change, on a copy of the project…' : 'Reading the code as it was analyzed…';
}

/** The files a change is made to, each with its lines. */
function Change({ diff }: { diff: string }) {
  return <div className="space-y-2" data-testid="fix-change">{filesOfDiff(diff).map((f) => <ChangedFile key={f.file} {...f} />)}</div>;
}

/** What a person needs to make the change: the patch, copied or as a file, and the command that takes it. */
function TakeIt({ fix, name, again }: { fix: AFix; name: string; again: ReactNode }) {
  if (!fix.applies) {
    return (
      <div className="space-y-2">
        <p className="text-sm text-ink">A credential in these lines is redacted, so this is no patch to apply. Make the change by hand, or run <code>recurrsive fix</code> with <code>--apply</code> in your clone.</p>
        {again}
      </div>
    );
  }
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        <CopyButton text={fix.diff} name="the patch" label="Copy the patch" className={buttonClass('primary', 'sm')} />
        <a href={`data:text/x-diff;charset=utf-8,${encodeURIComponent(fix.diff)}`} download={`${name}.patch`} className={buttonClass('secondary', 'sm')}>
          <Download className="h-3.5 w-3.5" aria-hidden="true" />
          Download it
        </a>
        {again}
      </div>
      <p className="text-xs text-muted">
        <code>git apply {name}.patch</code> makes the change, in the project&apos;s directory. Once it is committed, the next analysis records it as verified.
      </p>
    </div>
  );
}

/** Who wrote it, for whom, when, and of what. */
function WrittenBy({ asked, fix }: { asked: FixAsked; fix: AFix }) {
  return (
    <p className="text-xs text-muted">
      Written by {fix.model}{asked.asked_by ? ` for ${asked.asked_by}` : ''} <span title={formatDateTime(fix.written_at)}>{timeAgo(fix.written_at)}</span>, for commit <code>{fix.commit.slice(0, 10)}</code>. Nothing of the project was run: read the change, and run its tests.
    </p>
  );
}

/** The fix of one case: what came of it, or the button that asks for one. Nothing where none can be asked for and none was. */
export function WrittenFix({ opportunity, finding, fixes, onAsked, first = false }: {
  opportunity: string;
  finding: string;
  fixes: OpportunityFixes;
  /** Read the opportunity again: what was asked for is on it. */
  onAsked: () => Promise<void>;
  /** It is the first case's: the page's palette offers it. */
  first?: boolean;
}) {
  const { user } = useAuth();
  const href = useProjectHref();
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const asked = fixes.asked.find((f) => f.finding_id === finding);
  const not = fixes.refused ?? fixes.refused_of[finding] ?? null;
  const may = hasRole(user?.role, 'analyst') && not === null;
  const press = async () => {
    setSending(true);
    setError(null);
    try {
      await askForFix(opportunity, finding);
      await onAsked();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSending(false);
    }
  };
  useActions('open', 'This opportunity', first && may && !asked && !sending ? [{ says: 'Write a fix', run: () => void press() }] : []);

  const button = (label: string) => may && (
    <button type="button" disabled={sending} onClick={() => void press()} className={buttonClass('secondary', 'sm')}>
      <WandSparkles className="h-3.5 w-3.5" aria-hidden="true" />
      {sending ? 'Asking…' : label}
    </button>
  );
  const failure = error && <p role="alert" className="text-sm text-danger">{error}</p>;

  if (!asked) {
    if (!may) return fixes.refused === null && not ? <p className="text-xs text-muted" data-testid="no-fix">{not}</p> : null;
    return (
      <div className="space-y-1.5" data-testid="write-fix">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
          {button('Write a fix')}
          {first && <span className="text-xs text-muted">A language model writes it, and the rules check it on a copy. Nothing changes in your repository.</span>}
        </div>
        {failure}
      </div>
    );
  }
  if (asked.state === 'writing') {
    return (
      <Callout tone="info" icon={Loader2} spin role="status" aria-live="polite" title={doing(asked.stage)} data-testid="fix-writing">
        <p className="text-muted">You can leave this page: what comes of it is kept here.</p>
      </Callout>
    );
  }
  const { fix } = asked;
  if (!fix) {
    return (
      <div className="space-y-2" data-testid="fix-failed">
        <Callout tone="warning" title="No fix was written." action={button('Try again')}>{asked.why && <p>{asked.why}</p>}</Callout>
        {failure}
      </div>
    );
  }
  const name = `fix-${finding.slice(0, 8)}`;
  if (!fix.proven) {
    return (
      <section aria-label="The change the model wrote" className="space-y-2 rounded-lg border border-edge p-3" data-testid="fix-unproven">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <p className="min-w-0 flex-1 basis-64 text-sm text-ink"><Tag tone="warning" className="mr-2">Not a fix</Tag> The model wrote a change, and the rules did not take it:</p>
          {button('Try again')}
        </div>
        <ul className="list-disc space-y-1 pl-5 text-sm text-ink">{fix.because.map((why) => <li key={why}><Inline text={why} /></li>)}</ul>
        {fix.diff && <More summary="See the change it wrote" className="text-sm"><Change diff={fix.diff} /></More>}
        <WrittenBy asked={asked} fix={fix} />
        {failure}
      </section>
    );
  }
  return (
    <section aria-label="The fix the model wrote" className="space-y-3 rounded-lg border border-edge p-3" data-testid="fix-proven">
      <p className="text-sm text-ink">
        <Tag tone="success" className="mr-2" title="The rule no longer finds this, no rule finds anything new, every file it touches still parses, and every import still leads to a file">Proven by the rules</Tag>{' '}
        <Inline text={fix.says} />
      </p>
      {asked.outdated && <Callout tone="warning" title="The project was analyzed at another commit since.">The change may no longer go in as it is. Write it again if it does not.</Callout>}
      {asked.meets.length > 0 && (
        <Callout tone="info" title={`${asked.meets.length === 1 ? 'Another fix changes' : `${asked.meets.length} other fixes change`} the same lines.`}>
          <p>Make one of them, and once the project is analyzed again have the {asked.meets.length === 1 ? 'other' : 'others'} written for the code as it is then:</p>
          <ul className="mt-1 list-disc space-y-0.5 pl-5">
            {asked.meets.map((m) => <li key={m.finding_id}><Link href={href(`/opportunities/${encodeURIComponent(m.opportunity)}`)} className="text-link">{m.title}</Link>, in {m.files.map((f, i) => <span key={f}>{i > 0 && ', '}<code className="wrap-anywhere">{f}</code></span>)}</li>)}
          </ul>
        </Callout>
      )}
      <Change diff={fix.diff} />
      {fix.leaves.length > 0 && (
        <div className="text-sm text-ink">
          <p className="font-medium">Left to you:</p>
          <ul className="mt-1 list-disc space-y-1 pl-5">{fix.leaves.map((left) => <li key={left}><Inline text={left} /></li>)}</ul>
        </div>
      )}
      {fix.seen.length > 0 && (
        <More summary={`Written after ${plural(fix.seen.length, 'place')} elsewhere in the project`} className="text-sm">
          <ul className="list-disc space-y-0.5 pl-5 text-muted">{fix.seen.map((place) => <li key={place}><code className="wrap-anywhere">{place}</code></li>)}</ul>
        </More>
      )}
      <TakeIt fix={fix} name={name} again={button('Write another')} />
      <WrittenBy asked={asked} fix={fix} />
      {failure}
    </section>
  );
}
