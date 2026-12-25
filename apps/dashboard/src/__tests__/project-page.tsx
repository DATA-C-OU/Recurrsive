/**
 * Render a page the way the app does: inside the projects context and the
 * real project layout, at `/projects/<slug>/…`. Only fetch is replaced; the
 * projects list it needs is answered by `answerProjects`.
 */

import type { ReactElement, ReactNode } from 'react';
import { render } from '@testing-library/react';
import ProjectLayout from '../app/projects/[project]/layout';
import { ProjectsProvider } from '@/lib/projects-context';
import type { Project } from '@/lib/api';
import { goTo } from './navigation';
import { jsonResponse } from './fixtures';

export const PROJECT: Project = {
  id: 'p1',
  name: 'WeRhythm (production)',
  slug: 'werhythm-production',
  description: '',
  repository: 'https://github.com/org/werhythm',
  branch: 'production',
  commitsUrl: 'https://github.com/org/werhythm/commit/',
  language: 'typescript',
  frameworks: ['fastify'],
  healthScore: 80,
  lastAnalysis: '2026-12-01T07:00:00.000Z',
  lastFailure: null,
  engineChanged: false,
  standing: null,
  createdAt: '2026-11-28T07:00:00.000Z',
  updatedAt: '2026-12-01T07:00:00.000Z',
};

/** The projects list, for `GET /api/v1/projects` (with or without a query); null for any other URL. */
export function answerProjects(url: string, projects: Project[] = [PROJECT]): Response | null {
  return /^\/api\/v1\/projects(\?|$)/.test(url) ? jsonResponse({ data: projects, total: projects.length }) : null;
}

export function renderProjectPage(ui: ReactElement, sub = '') {
  goTo(`/projects/${PROJECT.slug}${sub}`);
  return render(ui, {
    wrapper: ({ children }: { children: ReactNode }) => (
      <ProjectsProvider>
        <ProjectLayout>{children}</ProjectLayout>
      </ProjectsProvider>
    ),
  });
}
