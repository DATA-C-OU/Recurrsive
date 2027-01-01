"use client";

/**
 * @module Written fix
 *
 * A fix of one case, under the code it is of: asked for by a press, written
 * by the language model the server has, and proven by the rules on a copy of
 * the project. What is shown is what the rules said, never the model alone:
 * a change they did not prove is said to be one. It is a change to read and
 * to make: nothing happens in the repository, until somebody presses to have
 * a proven one opened there as a pull request.
 */

import { useState, type ReactNode } from 'react';
import Link from 'next/link';
import { Download, GitPullRequestArrow, Loader2, WandSparkles } from 'lucide-react';
import { ChooseAModel } from '@/components/model';
import { buttonClass } from '@/components/button-class';
import { Callout, Tag } from '@/components/callout';
import { ChangedFile, filesOfDiff } from '@/components/changed-file';
import { CopyButton } from '@/components/copy-button';
import { Inline } from '@/components/inline';
import { More } from '@/components/opens';
import { useActions } from '@/hooks/useActions';
import { askForFix, openPullRequest, type FixAsked, type OpportunityFixes, type WrittenFix as AFix } from '@/lib/api';
import { errorMessage } from '@/lib/api/client';
import { useAuth } from '@/lib/auth-context';
import { hasRole } from '@/lib/navigation';
import { formatDateTime, plural, timeAgo } from '@/lib/format';
import { useProjectHref } from '@/lib/projects-context';
import { PRODUCT } from '@/lib/product';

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

/** "Pull request", at the start of a sentence. */
const begun = (words: string): string => `${words.charAt(0).toUpperCase()}${words.slice(1)}`;

/** What a fix was opened as, and what says whether it landed. */
function Opened({ as: { label, url, into, opened_by: by, opened_at: at }, here }: { as: NonNullable<FixAsked['pull_request']>; here: OpportunityFixes['pull_requests'] }) {
  return (
    <p className="text-sm text-ink" data-testid="fix-opened">
      <Tag tone="success" className="mr-2">Opened</Tag>{' '}
      <a href={url} target="_blank" rel="noopener noreferrer" className="text-link">{begun(here?.calls ?? 'pull request')} {label}</a>{here ? ` on ${here.repository}` : ''}, into <code>{into}</code>{by ? `, by ${by}` : ''} <span title={formatDateTime(at)}>{timeAgo(at)}</span>. Once it is merged, the next analysis says whether the fix landed.
    </p>
  );
}

/** What a person needs to make the change: a pull request where one can be opened, the patch, copied or as a file, and the command that takes it. */
function TakeIt({ fix, name, open, isOpened, again }: { fix: AFix; name: string; open: { button: ReactNode; says: string } | null; isOpened: boolean; again: ReactNode }) {
  if (!fix.applies) {
    return (
      <div className="space-y-2">
        <p className="text-sm text-ink">A credential in these lines is redacted, so this is no patch to apply. Make the change by hand, or run <code>{PRODUCT.command} fix</code> with <code>--apply</code> in your clone.</p>
        {again}
      </div>
    );
  }
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        {open?.button}
        <CopyButton text={fix.diff} name="the patch" label="Copy the patch" className={buttonClass(open || isOpened ? 'secondary' : 'primary', 'sm')} />
        <a href={`data:text/x-diff;charset=utf-8,${encodeURIComponent(fix.diff)}`} download={`${name}.patch`} className={buttonClass('secondary', 'sm')}>
          <Download className="h-3.5 w-3.5" aria-hidden="true" />
          Download it
        </a>
        {again}
      </div>
      {open && <p className="text-xs text-muted">{open.says}</p>}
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

/** Other proven fixes written against the same lines, of which only one can be made. */
function Meets({ others }: { others: FixAsked['meets'] }) {
  const href = useProjectHref();
  if (others.length === 0) return null;
  const isOne = others.length === 1;
  return (
    <Callout tone="info" title={`${isOne ? 'Another fix changes' : `${others.length} other fixes change`} the same lines.`}>
      <p>Make one of them, and once the project is analyzed again have the {isOne ? 'other' : 'others'} written for the code as it is then:</p>
      <ul className="mt-1 list-disc space-y-0.5 pl-5">
        {others.map((m) => <li key={m.finding_id}><Link href={href(`/opportunities/${encodeURIComponent(m.opportunity)}`)} className="text-link">{m.title}</Link>, in {m.files.map((f, i) => <span key={f}>{i > 0 && ', '}<code className="wrap-anywhere">{f}</code></span>)}</li>)}
      </ul>
    </Callout>
  );
}

/** What stays with a person, and what of the project the fix was written after. */
function Besides({ fix }: { fix: AFix }) {
  return (
    <>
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
    </>
  );
}

/** That pull requests are off for the project: an admin is led to where they are turned on. */
function PullRequestsOff({ here }: { here: NonNullable<OpportunityFixes['pull_requests']> }) {
  const { user } = useAuth();
  return (
    <p className="text-xs text-muted" data-testid="pull-requests-off">
      {hasRole(user?.role, 'admin') ? <>To open fixes as {here.calls}s on {here.repository}, turn that on under <Link href="/connections" className="text-link">Issues and pull requests</Link>.</> : here.refused}
    </p>
  );
}

/** A fix the rules proved: what it does, the change, and every way to take it. */
function Proven({ asked, fix, name, here, open, again, failure }: {
  asked: FixAsked;
  fix: AFix;
  name: string;
  here: OpportunityFixes['pull_requests'];
  open: ReactNode;
  again: ReactNode;
  failure: ReactNode;
}) {
  const opened = asked.pull_request;
  return (
    <section aria-label="The fix the model wrote" className="space-y-3 rounded-lg border border-edge p-3" data-testid="fix-proven">
      <p className="text-sm text-ink">
        <Tag tone="success" className="mr-2" title="The rule no longer finds this, no rule finds anything new, every file it touches still parses, and every import still leads to a file">Proven by the rules</Tag>{' '}
        <Inline text={fix.says} />
      </p>
      {asked.outdated && <Callout tone="warning" title="The project was analyzed at another commit since.">The change may no longer go in as it is. Write it again if it does not.</Callout>}
      <Meets others={asked.meets} />
      <Change diff={fix.diff} />
      <Besides fix={fix} />
      {opened && <Opened as={opened} here={here} />}
      <TakeIt fix={fix} name={name} again={again} isOpened={opened !== null} open={open && here ? { button: open, says: `The ${here.calls} is opened on ${here.repository}, on a branch of its own. Nothing is merged.` } : null} />
      {here?.code === 'PULL_REQUESTS_OFF' && fix.applies && !opened && <PullRequestsOff here={here} />}
      <WrittenBy asked={asked} fix={fix} />
      {failure}
    </section>
  );
}

/** A change the rules did not take: said to be none, with why. */
function NotAFix({ asked, fix, again, failure }: { asked: FixAsked; fix: AFix; again: ReactNode; failure: ReactNode }) {
  return (
    <section aria-label="The change the model wrote" className="space-y-2 rounded-lg border border-edge p-3" data-testid="fix-unproven">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <p className="min-w-0 flex-1 basis-64 text-sm text-ink"><Tag tone="warning" className="mr-2">Not a fix</Tag> The model wrote a change, and the rules did not take it:</p>
        {again}
      </div>
      <ul className="list-disc space-y-1 pl-5 text-sm text-ink">{fix.because.map((why) => <li key={why}><Inline text={why} /></li>)}</ul>
      {fix.diff && <More summary="See the change it wrote" className="text-sm"><Change diff={fix.diff} /></More>}
      <WrittenBy asked={asked} fix={fix} />
      {failure}
    </section>
  );
}

/** What can be pressed for: a fix to be written, a proven one to be opened. */
const PRESSED = { write: askForFix, open: openPullRequest } as const;

/** Whether a proven fix is there to be opened as a pull request, and can be. */
const canBeOpened = (asked: FixAsked | undefined, here: OpportunityFixes['pull_requests']): boolean =>
  here !== null && here.refused === null && asked?.fix?.proven === true && asked.fix.applies && asked.pull_request === null;

/** Where none can be asked for: why of this case; or, once on a page, the model that is missing where that is all. */
function NoFix({ why, first }: { why: string | null; first: boolean }) {
  if (why) return <p className="text-xs text-muted" data-testid="no-fix">{why}</p>;
  return first ? <ChooseAModel does="It writes this fix, and the rules check it on a copy." /> : null;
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
  const [sending, setSending] = useState<keyof typeof PRESSED | null>(null);
  const [error, setError] = useState<string | null>(null);
  const asked = fixes.asked.find((f) => f.finding_id === finding);
  const not = fixes.refused ?? fixes.refused_of[finding] ?? null;
  const isAnalyst = hasRole(user?.role, 'analyst');
  const may = isAnalyst && not === null;
  const calls = fixes.pull_requests?.calls ?? 'pull request';
  const canOpen = isAnalyst && canBeOpened(asked, fixes.pull_requests);
  const press = async (what: keyof typeof PRESSED) => {
    setSending(what);
    setError(null);
    try {
      await PRESSED[what](opportunity, finding);
      await onAsked();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSending(null);
    }
  };
  const offered = [...(may && !asked ? [{ says: 'Write a fix', run: () => void press('write') }] : []), ...(canOpen ? [{ says: `Open the fix as a ${calls}`, run: () => void press('open') }] : [])];
  useActions('open', 'This opportunity', first && sending === null ? offered : []);

  const button = (label: string) => may && (
    <button type="button" disabled={sending !== null} onClick={() => void press('write')} className={buttonClass('secondary', 'sm')}>
      <WandSparkles className="h-3.5 w-3.5" aria-hidden="true" />
      {sending === 'write' ? 'Asking…' : label}
    </button>
  );
  const open = canOpen && (
    <button type="button" disabled={sending !== null} onClick={() => void press('open')} className={buttonClass('primary', 'sm')}>
      <GitPullRequestArrow className="h-3.5 w-3.5" aria-hidden="true" />
      {sending === 'open' ? 'Opening…' : `Open a ${calls}`}
    </button>
  );
  const failure = error && <p role="alert" className="text-sm text-danger">{error}</p>;

  if (!asked) {
    if (!may) return <NoFix why={fixes.refused === null ? not : null} first={first} />;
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
  if (!asked.fix) {
    return (
      <div className="space-y-2" data-testid="fix-failed">
        <Callout tone="warning" title="No fix was written." action={button('Try again')}>{asked.why && <p>{asked.why}</p>}</Callout>
        {failure}
      </div>
    );
  }
  return asked.fix.proven
    ? <Proven asked={asked} fix={asked.fix} name={`fix-${finding.slice(0, 8)}`} here={fixes.pull_requests} open={open} again={button('Write another')} failure={failure} />
    : <NotAFix asked={asked} fix={asked.fix} again={button('Try again')} failure={failure} />;
}
