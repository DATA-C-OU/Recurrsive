'use client';

/**
 * Every page of one project (`/projects/<slug>/…`). The project comes from the
 * address: the scope is set before the pages render, so each of their API
 * calls carries it; switching project re-mounts them. A link by the project's
 * id (which, unlike the slug, never changes) shows the slug; an unknown
 * project says so.
 */

import { useEffect, useLayoutEffect, useSyncExternalStore, type ReactNode } from 'react';
import Link from 'next/link';
import { useParams, usePathname, useRouter } from 'next/navigation';
import { FolderX } from 'lucide-react';
import { analyzeProject } from '@/components/analysis-control';
import { Page } from '@/components/page';
import { EmptyState, ErrorState, LoadingState } from '@/components/data-state';
import { useActions } from '@/lib/actions';
import type { Project } from '@/lib/api';
import { errorMessage } from '@/lib/api/client';
import { useAuth } from '@/lib/auth-context';
import { dataChanged } from '@/lib/data-changed';
import { hasRole } from '@/lib/navigation';
import { say } from '@/lib/said';
import { findProject, useProjects } from '@/lib/projects-context';
import { getProjectScope, setProjectScope, subscribeToProjectScope } from '@/lib/project-selection';

/** What can be done with a project on each of its pages. */
function ProjectActions({ project }: { project: Project }) {
  const { user } = useAuth();
  async function analyze() {
    try {
      await analyzeProject(project.repository, project.branch);
      dataChanged();
      say({ text: 'An analysis was asked for: the Overview says how far it is.' });
    } catch (err) {
      say({ text: `Not analyzed: ${errorMessage(err)}` });
    }
  }
  useActions('page', 'This project', hasRole(user?.role, 'analyst') && project.repository ? [{ says: 'Analyze it now', run: () => void analyze() }] : []);
  return null;
}

export default function ProjectLayout({ children }: { children: ReactNode }) {
  const params = useParams<{ project: string }>();
  const ref = decodeURIComponent(params.project);
  const pathname = usePathname();
  const router = useRouter();
  const { projects, error, reload } = useProjects();
  const project = findProject(projects, ref);
  const scope = useSyncExternalStore(subscribeToProjectScope, getProjectScope, () => null);
  // Scope by slug once known (one name for the project in every request), by the URL segment until then
  const scopeRef = project?.slug ?? ref;

  useLayoutEffect(() => {
    setProjectScope(scopeRef);
    return () => setProjectScope(null);
  }, [scopeRef]);

  useEffect(() => {
    // A link by id: show the slug, the project's name in addresses
    if (project && ref !== project.slug) {
      const rest = pathname.slice(`/projects/${params.project}`.length);
      router.replace(`/projects/${encodeURIComponent(project.slug)}${rest}${window.location.search}`);
    }
  }, [project, ref, pathname, params.project, router]);

  if (project === undefined && error) {
    return (
      <Page title="Project">
        <ErrorState error={error} onRetry={reload} title="Could not load the projects" />
      </Page>
    );
  }
  if (project === null) {
    return (
      <Page title="Project not found">
        <EmptyState
          icon={<FolderX className="h-6 w-6" aria-hidden="true" />}
          title={`No project “${ref}”`}
          description={
            <>
              It may have been deleted, or its slug changed. <Link href="/" className="text-link">See all projects</Link>
            </>
          }
        />
      </Page>
    );
  }
  if (project === undefined || scope !== scopeRef) return <LoadingState label="Loading project…" />;
  return (
    <div key={project.id} className="contents">
      <ProjectActions project={project} />
      {children}
    </div>
  );
}
