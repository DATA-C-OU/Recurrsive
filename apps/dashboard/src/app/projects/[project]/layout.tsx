'use client';

/**
 * Every page of one project (`/projects/<slug>/…`). The project comes from the
 * address: the scope is set before the pages render, so each of their API
 * calls carries it; switching project re-mounts them. An address naming a
 * project by id is rewritten to its slug; an unknown project says so.
 */

import { useEffect, useLayoutEffect, useSyncExternalStore, type ReactNode } from 'react';
import Link from 'next/link';
import { useParams, usePathname, useRouter } from 'next/navigation';
import { FolderX } from 'lucide-react';
import { Page } from '@/components/page';
import { EmptyState, LoadingState } from '@/components/data-state';
import { findProject, useProjects } from '@/lib/projects-context';
import { getProjectScope, rememberProject, setProjectScope, subscribeToProjectScope } from '@/lib/project-selection';

export default function ProjectLayout({ children }: { children: ReactNode }) {
  const params = useParams<{ project: string }>();
  const ref = decodeURIComponent(params.project);
  const pathname = usePathname();
  const router = useRouter();
  const { projects } = useProjects();
  const project = findProject(projects, ref);
  const scope = useSyncExternalStore(subscribeToProjectScope, getProjectScope, () => null);
  // Scope by slug once known (one name for the project in every request), by the URL segment until then
  const scopeRef = project?.slug ?? ref;

  useLayoutEffect(() => {
    setProjectScope(scopeRef);
    return () => setProjectScope(null);
  }, [scopeRef]);

  useEffect(() => {
    if (!project) return;
    rememberProject(project.slug);
    // An older link by id: show the slug, the project's name in addresses
    if (ref !== project.slug) {
      const rest = pathname.slice(`/projects/${params.project}`.length);
      router.replace(`/projects/${encodeURIComponent(project.slug)}${rest}${window.location.search}`);
    }
  }, [project, ref, pathname, params.project, router]);

  if (project === null) {
    return (
      <Page title="Project not found">
        <EmptyState
          icon={<FolderX className="h-6 w-6" aria-hidden="true" />}
          title={`No project “${ref}”`}
          description={
            <>
              It may have been deleted or renamed. <Link href="/" className="text-blue-300 underline">See all projects</Link>
            </>
          }
        />
      </Page>
    );
  }
  if (project === undefined || scope !== scopeRef) return <LoadingState label="Loading project…" />;
  return (
    <div key={project.id} className="contents">
      {children}
    </div>
  );
}
