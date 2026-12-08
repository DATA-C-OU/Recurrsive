/**
 * @module @recurrsive/server/routes/projects
 *
 * Multi-project support routes.
 *
 * Provides CRUD operations for managing multiple projects within
 * a single Recurrsive instance. Each project has its own analysis
 * context, findings, and opportunities.
 *
 * @packageDocumentation
 */

import type { FastifyInstance } from 'fastify';
import { createLogger } from '@recurrsive/core';
import { analysedPathOf, analysedPathOfProject, hasEmbeddedCredentials, isGitUrl, isValidBranch, newProjectRecord, repositoryProblem, slugify, uniqueSlug, type ProjectRecord } from '../project-records.js';
import { nowISO } from '@recurrsive/core';
import { authMiddleware } from '../middleware/auth.js';
import { store } from '../store.js';
import { projects, HttpError } from '../project-states.js';
import type { AnalysisCache } from '../state.js';

const logger = createLogger({ context: { component: 'server:routes:projects' } });

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

type Project = ProjectRecord;

// ---------------------------------------------------------------------------
// Route registration
// ---------------------------------------------------------------------------

export async function registerProjectRoutes(app: FastifyInstance): Promise<void> {
  // List all projects
  app.get('/api/v1/projects', { preHandler: [authMiddleware] }, async (request, reply) => {
    try {
      const list = (await store.all<Project>('projects'))
        .sort((a, b) => a.name.localeCompare(b.name));

      return reply.status(200).send({
        data: list,
        total: list.length,
      });
    } catch (err) {
      logger.error('Failed to list projects.', { url: request.url, error: err instanceof Error ? err.message : String(err) });
      return reply.status(500).send({ error: 'Internal server error', message: 'Failed to list projects.' });
    }
  });

  // ── Static sub-paths MUST be registered BEFORE the parametric `:id` route ──
  // Fastify matches parametric routes first if registered first, so
  // `/api/v1/projects/compare/health` would match `:id = "compare"` if
  // `:id` is registered before the static path.

  // Get project health comparison (across all projects)
  app.get('/api/v1/projects/compare/health', { preHandler: [authMiddleware] }, async (request, reply) => {
    try {
      const comparison = (await store.all<Project>('projects')).map(p => ({
        id: p.id,
        name: p.name,
        slug: p.slug,
        healthScore: p.healthScore ?? null,
        language: p.language ?? null,
        frameworks: p.frameworks ?? [],
        lastAnalysis: p.lastAnalysis,
      }));
      const scored = comparison.filter((p): p is typeof p & { healthScore: number } => typeof p.healthScore === 'number');

      return reply.status(200).send({
        data: comparison.sort((a, b) => (b.healthScore ?? -1) - (a.healthScore ?? -1)),
        total: comparison.length,
        /** Average over analysed projects only; null when none has been analysed. */
        avgHealth: scored.length > 0 ? Math.round(scored.reduce((sum, p) => sum + p.healthScore, 0) / scored.length) : null,
      });
    } catch (err) {
      logger.error('Failed to compare projects.', { url: request.url, error: err instanceof Error ? err.message : String(err) });
      return reply.status(500).send({ error: 'Internal server error', message: 'Failed to compare projects.' });
    }
  });

  // Get single project — registered AFTER static sub-paths
  app.get<{ Params: { id: string } }>('/api/v1/projects/:id', { preHandler: [authMiddleware] }, async (request, reply) => {
    try {
      const project = await store.get<Project>('projects', request.params.id);
      if (!project) {
        return reply.status(404).send({ error: 'Not Found', message: 'Project not found' });
      }
      return reply.status(200).send({ data: project });
    } catch (err) {
      logger.error('Failed to get project.', { url: request.url, error: err instanceof Error ? err.message : String(err) });
      return reply.status(500).send({ error: 'Internal server error', message: 'Failed to get project.' });
    }
  });

  // Get findings for a specific project
  app.get<{ Params: { id: string } }>('/api/v1/projects/:id/findings', { preHandler: [authMiddleware] }, async (request, reply) => {
    try {
      const project = await store.get<Project>('projects', request.params.id);
      if (!project) {
        return reply.status(404).send({ error: 'Not Found', message: 'Project not found' });
      }

      const cache = await store.get<AnalysisCache>('analysis_cache', analysedPathOfProject(project));

      return reply.status(200).send({
        data: cache?.findings ?? [],
        total: cache?.findings?.length ?? 0,
      });
    } catch (err) {
      logger.error('Failed to get project findings.', { url: request.url, error: err instanceof Error ? err.message : String(err) });
      return reply.status(500).send({ error: 'Internal server error', message: 'Failed to get project findings.' });
    }
  });

  // Get opportunities for a specific project
  app.get<{ Params: { id: string } }>('/api/v1/projects/:id/opportunities', { preHandler: [authMiddleware] }, async (request, reply) => {
    try {
      const project = await store.get<Project>('projects', request.params.id);
      if (!project) {
        return reply.status(404).send({ error: 'Not Found', message: 'Project not found' });
      }

      const cache = await store.get<AnalysisCache>('analysis_cache', analysedPathOfProject(project));

      return reply.status(200).send({
        data: cache?.opportunities ?? [],
        total: cache?.opportunities?.length ?? 0,
      });
    } catch (err) {
      logger.error('Failed to get project opportunities.', { url: request.url, error: err instanceof Error ? err.message : String(err) });
      return reply.status(500).send({ error: 'Internal server error', message: 'Failed to get project opportunities.' });
    }
  });


  // Create project
  app.post('/api/v1/projects', {
    preHandler: [authMiddleware],
    schema: {
      body: {
        type: 'object',
        required: ['name'],
        properties: {
          name: { type: 'string', minLength: 1 },
          repository: { type: 'string', minLength: 1 },
          gitUrl: { type: 'string', minLength: 1 },
          branch: { type: 'string', minLength: 1, maxLength: 200 },
          slug: { type: 'string' },
          description: { type: 'string' },
        },
        additionalProperties: false,
      },
    },
  }, async (request, reply) => {
    try {
      const body = request.body as Partial<Project> & { gitUrl?: string };
      const repository = body.repository ?? body.gitUrl;
      const branch = body.branch?.trim() || null;

      if (!body.name || !repository) {
        return reply.status(400).send({
          error: 'Bad Request',
          message: 'name and repository (or gitUrl) are required',
        });
      }

      if (hasEmbeddedCredentials(repository)) {
        return reply.status(400).send({ error: 'Bad Request', message: 'Remove the credentials from the URL; an admin can add a read-only token for its host under Settings → Repository access.' });
      }
      const unusable = repositoryProblem(repository);
      if (unusable) return reply.status(400).send({ error: 'Bad Request', message: `"repository" ${unusable}.` });
      const all = await store.all<ProjectRecord>('projects');
      if (branch && (!isGitUrl(repository) || !isValidBranch(branch))) {
        return reply.status(400).send({ error: 'Bad Request', message: isGitUrl(repository) ? `"${branch}" is not a branch name.` : 'A branch applies to git URLs only.' });
      }
      const same = all.find((p) => analysedPathOfProject(p) === analysedPathOf(repository, branch));
      if (same) {
        return reply.status(409).send({ error: 'Conflict', message: `This repository${branch ? ` on ${branch}` : ''} is already the project "${same.name}".`, code: 'PROJECT_EXISTS', project: { id: same.id, slug: same.slug } });
      }
      const slugs = all.map((p) => p.slug);
      if (body.slug && slugs.includes(slugify(body.slug))) {
        return reply.status(409).send({ error: 'Conflict', message: `The slug "${slugify(body.slug)}" is taken.`, code: 'SLUG_TAKEN' });
      }
      const project = newProjectRecord({ name: body.name, repository, branch, description: body.description, slug: body.slug ? slugify(body.slug) : uniqueSlug(body.name, slugs) });
      await store.set('projects', project.id, project);
      return reply.status(201).send({ data: project });
    } catch (err) {
      logger.error('Failed to create project.', { url: request.url, error: err instanceof Error ? err.message : String(err) });
      return reply.status(500).send({ error: 'Internal server error', message: 'Failed to create project.' });
    }
  });

  // Update project
  app.put<{ Params: { id: string } }>('/api/v1/projects/:id', {
    preHandler: [authMiddleware],
    schema: {
      body: {
        type: 'object',
        properties: {
          name: { type: 'string', minLength: 1, maxLength: 200 },
          slug: { type: 'string', minLength: 1, maxLength: 100 },
          description: { type: 'string' },
          repository: { type: 'string' },
          branch: { type: ['string', 'null'], maxLength: 200 },
        },
        additionalProperties: false,
      },
    },
  }, async (request, reply) => {
    try {
      const project = await store.get<Project>('projects', request.params.id);
      if (!project) {
        return reply.status(404).send({ error: 'Not Found', message: 'Project not found' });
      }

      const body = request.body as Partial<Project>;
      const branchChanged = body.branch !== undefined && (body.branch || null) !== (project.branch ?? null);
      if (branchChanged && project.lastAnalysis) {
        return reply.status(409).send({ error: 'Conflict', message: 'This project has analyses of its branch; add the other branch as a new project instead.', code: 'REPOSITORY_ANALYSED' });
      }
      if (branchChanged && body.branch && (!isGitUrl(body.repository ?? project.repository) || !isValidBranch(body.branch))) {
        return reply.status(400).send({ error: 'Bad Request', message: `"${body.branch}" is not a branch name of a git repository.` });
      }
      if (body.repository !== undefined && body.repository !== project.repository && project.lastAnalysis) {
        return reply.status(409).send({ error: 'Conflict', message: 'This project has analyses of its repository; add the other repository as a new project instead.', code: 'REPOSITORY_ANALYSED' });
      }
      if (body.repository !== undefined && hasEmbeddedCredentials(body.repository)) {
        return reply.status(400).send({ error: 'Bad Request', message: 'Remove the credentials from the URL; an admin can add a read-only token for its host under Settings → Repository access.' });
      }
      const unusable = body.repository !== undefined ? repositoryProblem(body.repository) : null;
      if (unusable) return reply.status(400).send({ error: 'Bad Request', message: `"repository" ${unusable}.` });
      const others = (await store.all<ProjectRecord>('projects')).filter((p) => p.id !== project.id);
      const repository = body.repository ?? project.repository;
      const branch = body.branch !== undefined ? body.branch || null : project.branch ?? null;
      const same = others.find((p) => analysedPathOfProject(p) === analysedPathOf(repository, branch ?? undefined));
      if (same) {
        return reply.status(409).send({ error: 'Conflict', message: `This repository${branch ? ` on ${branch}` : ''} is already the project "${same.name}".`, code: 'PROJECT_EXISTS', project: { id: same.id, slug: same.slug } });
      }
      if (body.slug !== undefined && slugify(body.slug) !== project.slug
        && others.some((p) => p.slug === slugify(body.slug!))) {
        return reply.status(409).send({ error: 'Conflict', message: `The slug "${slugify(body.slug)}" is taken.`, code: 'SLUG_TAKEN' });
      }
      const updated: Project = {
        ...project,
        name: body.name ?? project.name,
        slug: body.slug !== undefined ? slugify(body.slug) : project.slug,
        description: body.description ?? project.description,
        repository,
        branch,
        updatedAt: nowISO(),
      };

      await store.set('projects', updated.id, updated);
      return reply.status(200).send({ data: updated });
    } catch (err) {
      logger.error('Failed to update project.', { url: request.url, error: err instanceof Error ? err.message : String(err) });
      return reply.status(500).send({ error: 'Internal server error', message: 'Failed to update project.' });
    }
  });

  // Delete project
  // Erases the project's results, decisions and history for everyone: admin only
  app.delete<{ Params: { id: string } }>('/api/v1/projects/:id', { preHandler: [authMiddleware], config: { access: 'admin' } }, async (request, reply) => {
    try {
      const record = await store.get<ProjectRecord>('projects', request.params.id);
      if (!record) {
        return reply.status(404).send({ error: 'Not Found', message: 'Project not found' });
      }
      await projects.forget(record);
      return reply.status(204).send();
    } catch (err) {
      if (err instanceof HttpError) return reply.status(err.statusCode).send({ error: 'Conflict', message: err.message, code: err.code });
      return reply.status(500).send({ error: 'Internal server error', message: 'Failed to delete project.' });
    }
  });
}
