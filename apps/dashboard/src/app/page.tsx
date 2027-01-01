'use client';

/**
 * The workspace's home: its projects. Each opens on its own pages
 * (`/projects/<slug>`); with none yet, the first repository is analyzed here.
 */

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useProjects } from '@/lib/projects-context';
import { Plus, Rocket } from 'lucide-react';
import { buttonClass } from '@/components/button-class';
import { AnalyzeRepositories } from '@/components/analyze-repositories';
import { AskHome } from '@/components/ask/home';
import { Callout } from '@/components/callout';
import { Page, Section } from '@/components/page';
import { DataView, EmptyState, ErrorState, isEmptyList } from '@/components/data-state';
import { aheadIn, AnalysisQueueBar, AnalysisStatusBar, useAnalysisQueue, useAnalysisStatus } from '@/components/analysis-control';
import { ProjectRow } from '@/components/project-row';
import { useLiveApi } from '@/hooks/useApi';
import { ChooseAModel } from '@/components/model';
import { useAsks } from '@/hooks/useAssistant';
import { getConfig, getProjects, triggerAnalyses, updateConfig, type Project } from '@/lib/api';
import { errorMessage } from '@/lib/api/client';
import { useAuth } from '@/lib/auth-context';
import { hasRole } from '@/lib/navigation';
import { formatCount, plural } from '@/lib/format';
import { usePersonal } from '@/lib/personal';
import { PRODUCT } from '@/lib/product';

/** How many projects need someone, before the list says which and why. */
function InAll({ list }: { list: readonly Project[] }) {
  const failing = list.filter((p) => p.standing?.gate.verdict === 'fail').length;
  const open = list.reduce((n, p) => n + (p.standing?.open ?? 0), 0);
  return (
    <p className="text-sm text-muted" data-testid="projects-in-all">
      {failing === 0 ? 'Every analyzed project passes its gate' : `${formatCount(failing)} of ${plural(list.length, 'project')} ${failing === 1 ? 'fails its' : 'fail their'} gate`}
      {open === 0 ? '; none asks anything of you.' : `; ${plural(open, 'opportunity asks', 'opportunities ask')} for a decision, a fix or an analysis in all.`}
    </p>
  );
}

/** What a private repository needs first; and what else can be given than a git URL. */
function BeforeTheFirst({ isAdmin }: { isAdmin: boolean }) {
  const personal = usePersonal();
  return (
    <p className="text-xs text-muted">
      Private repository? {isAdmin ? <>Add a read-only token for its host under <Link href="/settings" className="underline">Settings → Repository access</Link> first.</> : 'An admin adds a read-only token for its host first.'}
      {personal ? null : ' A directory this server may read is given by its path.'}
    </p>
  );
}

/**
 * Projects another version of the product analyzed show what that version
 * found, and nobody analyzes them again unless a person does: one press asks
 * for all of them, or, for an admin whose workspace leaves it to people,
 * hands it to the server for good. Those that stay current are no news.
 */
function OutOfDate({ list, waits, isAdmin, onAsked }: { list: readonly Project[]; waits: (project: Project) => boolean; isAdmin: boolean; onAsked: () => void }) {
  const [asking, setAsking] = useState(false);
  const config = useLiveApi(() => (isAdmin ? getConfig() : Promise.resolve(undefined)), [isAdmin]);
  const [error, setError] = useState<string | null>(null);
  const changed = list.filter((p) => p.engineChanged && !p.staysCurrent && !waits(p));
  if (changed.length === 0) return null;
  // Of those, the ones that follow the workspace: the setting is what they wait for
  const kept = config.data?.current;
  const canHandOver = kept !== undefined && !kept.kept && changed.some((p) => p.keepCurrent == null);

  async function handOver() {
    setAsking(true);
    setError(null);
    try {
      await updateConfig({ keep_current: true });
      onAsked();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setAsking(false);
    }
  }

  async function analyze() {
    setAsking(true);
    setError(null);
    const { refused } = await triggerAnalyses(changed.map((p) => ({ project: p.id })));
    setAsking(false);
    if (refused.length > 0) {
      const named = refused.map(({ request, why }) => `${changed.find((p) => p.id === request.project)?.name}: ${errorMessage(why)}`);
      setError(`Not asked for: ${named.join(' ')}`);
    }
    onAsked();
  }

  return (
    <Callout
      tone="info"
      title={`${plural(changed.length, 'project is', 'projects are')} out of date`}
      action={
        <span className="flex flex-wrap gap-2">
          <button type="button" onClick={analyze} disabled={asking} className={buttonClass('secondary', 'sm')}>
            {asking ? 'Asking…' : changed.length === 1 ? 'Analyze it again' : `Analyze all ${formatCount(changed.length)} again`}
          </button>
          {canHandOver && <button type="button" onClick={handOver} disabled={asking} className={buttonClass('secondary', 'sm')}>Keep projects current</button>}
        </span>
      }
    >
      <p>
        A different version of {PRODUCT.name} analyzed {changed.length === 1 ? 'it' : 'them'}.{' '}
        {canHandOver && `Kept current, the server analyzes again by itself what is out of date: it looks every ${plural(kept.looks_every_minutes, 'minute')}.`}
      </p>
      {error && <p role="alert" className="mt-1 text-danger">{error}</p>}
    </Callout>
  );
}

/**
 * No project yet: analyze a repository right here, follow its progress, then
 * open it. Several are followed in the list they make. Which project this
 * page started is its page's to keep (`started`): the list has it from the
 * moment it is added, and this stands in the list's place until it opens.
 */
function FirstAnalysis({ onAsked, started, onStarted }: { onAsked: () => void; started: string | null; onStarted: (project: string) => void }) {
  const personal = usePersonal();
  const router = useRouter();
  const { user } = useAuth();
  const { reload: reloadProjects } = useProjects();
  // The status of the project this page started, by name (before that, the server has none to follow)
  const status = useAnalysisStatus(started ?? undefined);

  // When the run this page started finishes, open its project
  const done = started !== null && !status.running && status.data?.phase === 'complete';
  useEffect(() => {
    if (!done || !started) return;
    reloadProjects();
    router.push(`/projects/${encodeURIComponent(started)}`);
  }, [done, started, reloadProjects, router]);

  return (
    <EmptyState
      icon={<Rocket className="h-6 w-6" aria-hidden="true" />}
      title={started ? 'Analyzing your first project' : 'No project yet'}
      description={
        hasRole(user?.role, 'analyst') ? (
          <div className="space-y-3 text-left">
            {started ? (
              <>
                {/* Sent: what is asked now is to wait, so the form and how to fill it are gone */}
                <p>{PRODUCT.name} is cloning and analyzing it, usually in under a minute. It opens by itself when that is done.</p>
                <AnalysisStatusBar status={status.data} />
                {status.data?.phase === 'error' && (
                  <p><Link href={`/projects/${encodeURIComponent(started)}`} className="underline underline-offset-2">Open the project</Link> to analyze it again.</p>
                )}
              </>
            ) : (
              <>
                <p>{personal ? <>In a terminal, in a project of yours, <code>{PRODUCT.command} open</code> opens it here. Or give it now:</> : <>Paste a repository&apos;s git URL: {PRODUCT.name} clones it, analyzes it (usually under a minute) and opens it.</>}</p>
                <AnalyzeRepositories
                  onAsked={(asked, refused) => {
                    // One is followed here and opened; several are followed in the list they make
                    if (asked.length > 1 || refused > 0) return onAsked();
                    onStarted(asked[0]!.project.slug);
                    reloadProjects();
                    status.reload();
                  }}
                />
                <BeforeTheFirst isAdmin={hasRole(user?.role, 'admin')} />
              </>
            )}
          </div>
        ) : (
          'An analyst or admin adds the first repository; its results then appear here.'
        )
      }
    />
  );
}

const TITLE = 'Projects';
const SUBTITLE = 'Every repository this workspace analyzes, first the one that needs you most';

export default function ProjectsPage() {
  const { user } = useAuth();
  const canEdit = hasRole(user?.role, 'analyst');
  const queue = useAnalysisQueue();
  const { reload: reloadProjects } = useProjects();
  // Refetch when the queue empties so "last analyzed" and health update.
  const projects = useLiveApi(() => getProjects(), [queue.settled]);
  const [adding, setAdding] = useState(false);
  // The first project, added here and being analyzed: followed where it was added until it opens, though the list already has it
  const [first, setFirst] = useState<string | null>(null);
  const asked = () => { queue.reload(); projects.reload(); reloadProjects(); };
  const some = (projects.data?.length ?? 0) > 0 && first === null;
  // It opens on the box where questions are answered and there is something to ask about
  const asks = useAsks() && some;
  const add = canEdit && !adding && some ? (
    <button type="button" onClick={() => setAdding(true)} className={buttonClass(asks ? 'secondary' : 'primary', 'sm')}>
      <Plus className="h-4 w-4" aria-hidden="true" />
      Add projects
    </button>
  ) : undefined;

  return (
    <Page
      title={asks ? 'What do you want to know?' : TITLE}
      tab={TITLE}
      subtitle={asks ? undefined : SUBTITLE}
      actions={asks ? undefined : add}
    >
      {asks && (
        <>
          <AskHome projects={projects.data ?? []} />
          <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-3 pt-4">
            <div>
              <h2 className="text-lg font-semibold tracking-tight text-ink">{TITLE}</h2>
              <p className="text-sm text-muted">{SUBTITLE}</p>
            </div>
            {add}
          </div>
        </>
      )}
      {some && <ChooseAModel />}
      {some && (queue.error ? <ErrorState error={queue.error} onRetry={queue.reload} title="Could not load what is being analyzed" /> : <AnalysisQueueBar queue={queue.data} />)}
      {adding && (
        <Section title="Add projects" description="Each repository becomes a project and is analyzed: its name comes from its address, and is changed in its settings.">
          <AnalyzeRepositories onAsked={(_, refused) => { if (refused === 0) setAdding(false); asked(); }}>
            <button type="button" onClick={() => setAdding(false)} className={buttonClass('secondary')}>Cancel</button>
          </AnalyzeRepositories>
          <div className="mt-3"><BeforeTheFirst isAdmin={hasRole(user?.role, 'admin')} /></div>
        </Section>
      )}
      <DataView state={projects} loadingLabel="Loading projects…" isEmpty={(list) => first !== null || isEmptyList(list)} empty={<FirstAnalysis onAsked={asked} started={first} onStarted={setFirst} />}>
        {(list) => (
          <div className="space-y-3">
            {list.length > 1 && <InAll list={list} />}
            {canEdit && <OutOfDate isAdmin={hasRole(user?.role, 'admin')} list={list} waits={(p) => queue.data?.running?.projectId === p.id || aheadIn(queue.data, p.id) !== null} onAsked={asked} />}
            {/* In the server's order: first the one that needs someone most */}
            <ul className="space-y-3" aria-label="Projects">
              {list.map((p) => (
                <ProjectRow
                  key={p.id}
                  project={p}
                  canEdit={canEdit}
                  analyzing={queue.data?.running?.projectId === p.id}
                  ahead={aheadIn(queue.data, p.id)}
                  onAnalysisStarted={asked}
                />
              ))}
            </ul>
          </div>
        )}
      </DataView>
    </Page>
  );
}
