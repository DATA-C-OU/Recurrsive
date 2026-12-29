'use client';

/**
 * @module Projects context
 *
 * The workspace's projects, shared by the sidebar, the page header (its
 * project switcher) and the pages, and the project the address names
 * (`/projects/<slug>/…`), if any.
 */

import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { usePathname } from 'next/navigation';
import { getProjects, type Project } from '@/lib/api';
import { useAuth } from '@/lib/auth-context';
import { projectRefOf } from '@/lib/project-selection';
import { onDataChanged } from '@/lib/data-changed';
import { onServerBack } from '@/lib/server-away';

interface ProjectsValue {
  /** Every project, most recently analyzed first; undefined while loading, and when loading failed. */
  projects: Project[] | undefined;
  /** Why the projects could not be loaded, when they could not: never shown as "no projects". */
  error: unknown;
  /** The project segment of the address (slug or id), or null on workspace pages. */
  currentRef: string | null;
  /** The project the address names: undefined while loading, null when there is none (or no such project). */
  current: Project | null | undefined;
  reload: () => void;
}

const ProjectsContext = createContext<ProjectsValue | null>(null);

function byRecentAnalysis(a: Project, b: Project): number {
  return (b.lastAnalysis ?? '').localeCompare(a.lastAnalysis ?? '') || a.name.localeCompare(b.name);
}

/** The project a URL segment names: its slug, or its id (a link that survives a change of slug). */
export function findProject(projects: readonly Project[] | undefined, ref: string | null): Project | null | undefined {
  if (!ref) return null;
  if (!projects) return undefined;
  return projects.find((p) => p.slug === ref) ?? projects.find((p) => p.id === ref) ?? null;
}

export function ProjectsProvider({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  const pathname = usePathname();
  const [projects, setProjects] = useState<Project[] | undefined>(undefined);
  const [error, setError] = useState<unknown>(null);
  const [tick, setTick] = useState(0);

  useEffect(() => {
    if (!user) return;
    let canceled = false;
    getProjects()
      .then((list) => {
        if (canceled) return;
        setProjects([...list].sort(byRecentAnalysis));
        setError(null);
      })
      // A failed load is not an empty workspace: what was loaded before stays, and the failure is told
      .catch((err: unknown) => { if (!canceled) setError(err); });
    return () => { canceled = true; };
  }, [user, tick]);

  const reload = useCallback(() => setTick((t) => t + 1), []);
  // A project's health and "last analyzed" change when an analysis finishes, wherever it was started
  useEffect(() => onDataChanged(reload), [reload]);
  useEffect(() => onServerBack(reload), [reload]);
  const currentRef = projectRefOf(pathname);
  const value = useMemo<ProjectsValue>(
    () => ({ projects, error, currentRef, current: findProject(projects, currentRef), reload }),
    [projects, error, currentRef, reload],
  );

  return <ProjectsContext.Provider value={value}>{children}</ProjectsContext.Provider>;
}

export function useProjects(): ProjectsValue {
  const value = useContext(ProjectsContext);
  if (!value) throw new Error('useProjects must be used inside ProjectsProvider');
  return value;
}

/** The project of the page being shown (inside `/projects/<slug>/…`); throws elsewhere. */
export function useCurrentProject(): Project {
  const { current } = useProjects();
  if (!current) throw new Error('useCurrentProject is used on project pages only, once the project is loaded');
  return current;
}

/** The project of the page being shown, when there is one: null or undefined off a project's pages and wherever no projects are held. */
export function useProjectHere(): Project | null | undefined {
  return useContext(ProjectsContext)?.current;
}

/** The address of a commit of the current project on its repository's host; undefined when that is not known, and off a project's pages. */
export function useCommitHref(): (id: string) => string | undefined {
  const base = useContext(ProjectsContext)?.current?.commitsUrl;
  return useCallback((id) => (base ? `${base}${encodeURIComponent(id)}` : undefined), [base]);
}

/** Addresses of the current project's pages: `href('/findings')`. */
export function useProjectHref(): (sub?: string) => string {
  const value = useContext(ProjectsContext);
  const pathname = usePathname();
  const ref = value?.current?.slug ?? projectRefOf(pathname) ?? '';
  return useCallback((sub = '') => `/projects/${encodeURIComponent(ref)}${sub}`, [ref]);
}
