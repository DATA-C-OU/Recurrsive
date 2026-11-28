'use client';

/**
 * @module Projects context
 *
 * The list of projects and the one the dashboard shows, shared by the
 * sidebar switcher, the page header and the pages. Pages re-mount when the
 * choice changes, so every view reloads for the new project.
 */

import { createContext, useCallback, useContext, useEffect, useMemo, useState, useSyncExternalStore, type ReactNode } from 'react';
import { getProjects, type Project } from '@/lib/api';
import { useAuth } from '@/lib/auth-context';
import { getSelectedProject, getSelectionGeneration, setSelectedProject, subscribeToSelection } from '@/lib/project-selection';

interface ProjectsValue {
  /** Every project, newest analysis first; undefined while loading. */
  projects: Project[] | undefined;
  /** The chosen project id, or null for "most recently analysed". */
  selected: string | null;
  /** The project being shown: the chosen one, or the most recently analysed. */
  active: Project | null;
  /** Changes whenever the choice changes (used to re-mount views). */
  generation: number;
  select: (id: string | null) => void;
  reload: () => void;
}

const ProjectsContext = createContext<ProjectsValue | null>(null);

function byRecentAnalysis(a: Project, b: Project): number {
  return (b.lastAnalysis ?? '').localeCompare(a.lastAnalysis ?? '') || a.name.localeCompare(b.name);
}

export function ProjectsProvider({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  const selected = useSyncExternalStore(subscribeToSelection, getSelectedProject, () => null);
  const generation = useSyncExternalStore(subscribeToSelection, getSelectionGeneration, () => 0);
  const [projects, setProjects] = useState<Project[] | undefined>(undefined);
  const [tick, setTick] = useState(0);

  useEffect(() => {
    if (!user) return;
    let cancelled = false;
    getProjects()
      .then((list) => { if (!cancelled) setProjects([...list].sort(byRecentAnalysis)); })
      .catch(() => { if (!cancelled) setProjects([]); }); // the switcher hides; pages show their own errors
    return () => { cancelled = true; };
  }, [user, tick]);

  const reload = useCallback(() => setTick((t) => t + 1), []);
  const value = useMemo<ProjectsValue>(() => {
    const chosen = selected ? projects?.find((p) => p.id === selected) : undefined;
    const latest = projects?.find((p) => p.lastAnalysis) ?? null;
    return { projects, selected, active: chosen ?? latest, generation, select: setSelectedProject, reload };
  }, [projects, selected, generation, reload]);

  return <ProjectsContext.Provider value={value}>{children}</ProjectsContext.Provider>;
}

export function useProjects(): ProjectsValue {
  const value = useContext(ProjectsContext);
  if (!value) throw new Error('useProjects must be used inside ProjectsProvider');
  return value;
}

/** Re-mounts its children when the chosen project changes, so every view reloads. */
export function ProjectScope({ children }: { children: ReactNode }) {
  const { generation } = useProjects();
  return <div key={generation} className="contents">{children}</div>;
}
