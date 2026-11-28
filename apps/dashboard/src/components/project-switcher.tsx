'use client';

import { FolderGit2 } from 'lucide-react';
import { useProjects } from '@/lib/projects-context';

/** Choose the project every page shows. */
export function ProjectSwitcher() {
  const { projects, selected, active, select } = useProjects();
  if (!projects || projects.length === 0) return null;
  const latest = projects.find((p) => p.lastAnalysis);
  return (
    <label className="block px-4 pt-4 text-[11px] font-semibold uppercase tracking-widest text-text-secondary">
      <span className="mb-1.5 flex items-center gap-1.5">
        <FolderGit2 className="h-3.5 w-3.5" aria-hidden="true" />
        Project
      </span>
      <select
        value={selected ?? ''}
        onChange={(e) => select(e.target.value || null)}
        className="w-full rounded-lg border border-white/10 bg-white/5 px-2.5 py-2 text-sm font-normal normal-case tracking-normal text-text-primary focus:border-accent-blue/50 focus:outline-none"
        title={active ? `Showing ${active.name}` : undefined}
      >
        <option value="">Latest analysed{latest ? ` (${latest.name})` : ''}</option>
        {projects.map((p) => (
          <option key={p.id} value={p.id}>
            {p.name}{p.lastAnalysis ? '' : ' (not analysed yet)'}
          </option>
        ))}
      </select>
    </label>
  );
}
