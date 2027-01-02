/**
 * @module server/routes/projects
 *
 * Multi-project support routes.
 *
 * Provides CRUD operations for managing multiple projects within
 * a single the product instance. Each project has its own analysis
 * context, findings, and opportunities.
 *
 * @packageDocumentation
 */

import type { FastifyInstance } from 'fastify';
import { findProject, hasEmbeddedCredentials, isGitUrl, isProjectOf, shown, isValidBranch, newProjectRecord, repositoryProblem, slugify, uniqueSlug, type ProjectRecord, type ShownProject } from '../project-records.js';
import { cloneAddress, nowISO } from '#core';
import { byNeed } from '#engine';
import { authMiddleware } from '../middleware/auth.js';
import { store } from '../store.js';
import { allStandings, standingOfProject } from '../standings.js';
import { projects } from '../project-states.js';
import { getAnalysisSettings } from '../analysis-settings.js';
import { allLooks, lookOf } from '../project-looks.js';
import { sendError } from '../middleware/error-handler.js';

/** A refusal of a change: the status and what is said with it. */
type Refusal =
  | { status: 400 | 403; body: { error: string; message: string } }
  | { status: 409; body: { error: string; message: string; code: 'PROJECT_EXISTS' | 'REPOSITORY_ANALYSED' | 'SLUG_TAKEN'; /** The project that has it already. */ project?: { id: string; slug: string } } };

/**
 * Whether a change gives an analyzed project another address. Its repository
 * cannot be exchanged for another one, but its address can change: a
 * repository that was renamed or transferred is the same repository (which
 * `projects.sameRepository` decides, once the address is known usable).
 */
function movesRepository(project: ProjectRecord, body: Partial<Project>): boolean {
  return body.repository !== undefined && body.repository !== project.repository && Boolean(project.lastAnalysis);
}

/** Why a project cannot be changed as asked, from the request alone, or null when nothing in it is refused. */
function changeRefusal(project: ProjectRecord, body: Partial<Project>, role: string | undefined): Refusal | null {
  const branchChanged = body.branch !== undefined && (body.branch || null) !== (project.branch ?? null);
  if (branchChanged && project.lastAnalysis) {
    return { status: 409, body: { error: 'Conflict', message: 'This project has analyses of its branch; add the other branch as a new project instead.', code: 'REPOSITORY_ANALYSED' } };
  }
  if (branchChanged && body.branch && (!isGitUrl(body.repository ?? project.repository) || !isValidBranch(body.branch))) {
    return { status: 400, body: { error: 'Bad Request', message: `"${body.branch}" is not a branch name of a git repository.` } };
  }
  if ((body.lookupVulnerabilities !== undefined || body.modelReads !== undefined || body.explained !== undefined) && role !== 'admin') {
    return { status: 403, body: { error: 'Forbidden', message: 'Only an admin decides what of a project is sent outside the server.' } };
  }
  if (movesRepository(project, body) && role !== 'admin') {
    return { status: 403, body: { error: 'Forbidden', message: 'Only an admin changes where an analyzed project\'s repository is read from.' } };
  }
  if (body.repository === undefined) return null;
  if (hasEmbeddedCredentials(body.repository)) {
    return { status: 400, body: { error: 'Bad Request', message: 'Remove the credentials from the URL; an admin can add a read-only token for its host under Settings → Repository access.' } };
  }
  const unusable = repositoryProblem(body.repository);
  return unusable ? { status: 400, body: { error: 'Bad Request', message: `"repository" ${unusable}.` } } : null;
}

/** The refusal when another project already is what this one would become (its repository and branch, or its slug), or null. */
async function takenBy(project: ProjectRecord, body: Partial<Project>): Promise<Refusal | null> {
  const others = (await store.all<ProjectRecord>('projects')).filter((p) => p.id !== project.id);
  const repository = body.repository ?? project.repository;
  const branch = body.branch !== undefined ? body.branch || null : project.branch ?? null;
  const same = others.find((p) => isProjectOf(p, repository, branch));
  if (same) {
    return { status: 409, body: { error: 'Conflict', message: `This repository${branch ? ` on ${branch}` : ''} is already the project "${same.name}".`, code: 'PROJECT_EXISTS', project: { id: same.id, slug: same.slug } } };
  }
  if (body.slug !== undefined && slugify(body.slug) !== project.slug && others.some((p) => p.slug === slugify(body.slug!))) {
    return { status: 409, body: { error: 'Conflict', message: `The slug "${slugify(body.slug)}" is taken.`, code: 'SLUG_TAKEN' } };
  }
  return null;
}


// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

type Project = ProjectRecord;

/** A project as the API gives it, with what is known of it now. */
async function known(project: Project): Promise<ShownProject> {
  const [standing, settings, look] = await Promise.all([standingOfProject(project), getAnalysisSettings(), lookOf(project.id)]);
  return shown(project, { standing, settings, look });
}

// ---------------------------------------------------------------------------
// Route registration
// ---------------------------------------------------------------------------

export async function registerProjectRoutes(app: FastifyInstance): Promise<void> {
  // List all projects: first the one that needs someone most
  app.get('/api/v1/projects', { preHandler: [authMiddleware] }, async (request, reply) => {
    try {
      await projects.lookInFolders();
      const [standing, settings, looks] = await Promise.all([allStandings(), getAnalysisSettings(), allLooks()]);
      const list = (await store.all<Project>('projects')).map((project) => shown(project, { standing: standing(project), settings, look: looks.get(project.id) ?? null })).sort(byNeed);

      return reply.status(200).send({
        data: list,
        total: list.length,
      });
    } catch (err) {
      return sendError(request, reply, err, 'Failed to list projects');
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
        /** Average over analyzed projects only; null when none has been analyzed. */
        avgHealth: scored.length > 0 ? Math.round(scored.reduce((sum, p) => sum + p.healthScore, 0) / scored.length) : null,
      });
    } catch (err) {
      return sendError(request, reply, err, 'Failed to compare projects');
    }
  });

  // Get single project — registered AFTER static sub-paths
  app.get<{ Params: { id: string } }>('/api/v1/projects/:id', { preHandler: [authMiddleware] }, async (request, reply) => {
    try {
      const project = await findProject(request.params.id);
      if (!project) {
        return reply.status(404).send({ error: 'Not Found', message: 'Project not found' });
      }
      return reply.status(200).send({ data: await known(project) });
    } catch (err) {
      return sendError(request, reply, err, 'Failed to get project');
    }
  });


  // Create project
  app.post('/api/v1/projects', {
    preHandler: [authMiddleware],
    schema: {
      body: {
        type: 'object',
        required: ['name', 'repository'],
        properties: {
          name: { type: 'string', minLength: 1, maxLength: 200, description: 'What people call it' },
          repository: { type: 'string', minLength: 1, maxLength: 2048, description: 'Its git address, without credentials, or a directory this server may read' },
          branch: { type: 'string', minLength: 1, maxLength: 200, description: 'The branch to analyze: the repository’s default one when not given' },
          slug: { type: 'string', maxLength: 100, description: 'Its name in addresses, made from the name when not given' },
          description: { type: 'string', maxLength: 2000 },
        },
        additionalProperties: false,
      },
    },
  }, async (request, reply) => {
    try {
      const body = request.body as Pick<Project, 'name' | 'repository'> & Partial<Project>;
      const repository = cloneAddress(body.repository);
      const branch = body.branch?.trim() || null;

      if (hasEmbeddedCredentials(repository)) {
        return reply.status(400).send({ error: 'Bad Request', message: 'Remove the credentials from the URL; an admin can add a read-only token for its host under Settings → Repository access.' });
      }
      const unusable = repositoryProblem(repository);
      if (unusable) return reply.status(400).send({ error: 'Bad Request', message: `"repository" ${unusable}.` });
      const all = await store.all<ProjectRecord>('projects');
      if (branch && (!isGitUrl(repository) || !isValidBranch(branch))) {
        return reply.status(400).send({ error: 'Bad Request', message: isGitUrl(repository) ? `"${branch}" is not a branch name.` : 'A branch applies to git URLs only.' });
      }
      const same = all.find((p) => isProjectOf(p, repository, branch));
      if (same) {
        return reply.status(409).send({ error: 'Conflict', message: `This repository${branch ? ` on ${branch}` : ''} is already the project "${same.name}".`, code: 'PROJECT_EXISTS', project: { id: same.id, slug: same.slug } });
      }
      const slugs = all.map((p) => p.slug);
      if (body.slug && slugs.includes(slugify(body.slug))) {
        return reply.status(409).send({ error: 'Conflict', message: `The slug "${slugify(body.slug)}" is taken.`, code: 'SLUG_TAKEN' });
      }
      const project = newProjectRecord({ name: body.name, repository, branch, description: body.description, slug: body.slug ? slugify(body.slug) : uniqueSlug(body.name, slugs) });
      await store.set('projects', project.id, project);
      return reply.status(201).send({ data: await known(project) });
    } catch (err) {
      return sendError(request, reply, err, 'Failed to create project');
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
          slug: { type: 'string', minLength: 1, maxLength: 100, description: 'Its name in addresses' },
          description: { type: 'string', maxLength: 2000 },
          repository: { type: 'string', maxLength: 2048, description: 'Where the same repository lives now' },
          branch: { type: ['string', 'null'], maxLength: 200, description: 'null is the repository’s default one' },
          lookupVulnerabilities: { type: ['boolean', 'null'], description: 'Known vulnerabilities for this project: true always asks osv.dev, false never does, null follows the repository\'s configuration, then the workspace\'s setting (admin only)' },
          modelReads: { type: 'boolean', description: 'Whether a model may read this project: false, and no analysis of it is explained by one, no fix of it is written, nor can the assistant look into it (admin only)' },
          explained: { type: ['boolean', 'null'], description: 'Whether a model explains this project\'s analyses when a request does not say, those the server, a schedule or a push starts among them: true or false for this project, null follows the server\'s setting (admin only)' },
          keepCurrent: { type: ['boolean', 'null'], description: 'Whether the server looks at its repository and analyzes it again when it is out of date: true or false for this project, null follows the server\'s setting' },
        },
        additionalProperties: false,
      },
    },
  }, async (request, reply) => {
    try {
      const project = await findProject(request.params.id);
      if (!project) {
        return reply.status(404).send({ error: 'Not Found', message: 'Project not found' });
      }

      const given = request.body as Partial<Project>;
      const body: Partial<Project> = given.repository === undefined ? given : { ...given, repository: cloneAddress(given.repository) };
      const role = (request as typeof request & { user?: { role?: string } }).user?.role;
      const refusal = changeRefusal(project, body, role) ?? (await takenBy(project, body));
      if (refusal) return reply.status(refusal.status).send(refusal.body);
      const repository = body.repository ?? project.repository;
      const branch = body.branch !== undefined ? body.branch || null : project.branch ?? null;
      const moves = movesRepository(project, body);
      if (moves && !(await projects.sameRepository(project, repository))) {
        return reply.status(409).send({
          error: 'Conflict',
          message: 'This project has analyses of its repository. Its address can change to where the same repository now lives (the new address must answer with the same branches at the same commits as the old one, or hold the commit last analyzed when the old one no longer answers); add another repository as a new project instead.',
          code: 'REPOSITORY_ANALYSED',
        });
      }
      // The project's recorded data is filed by its address: it is carried before anything else changes
      const moved = moves ? await projects.moveTo(project, repository) : project;
      const updated: Project = {
        ...moved,
        name: body.name ?? project.name,
        slug: body.slug !== undefined ? slugify(body.slug) : project.slug,
        description: body.description ?? project.description,
        repository,
        branch,
        lookupVulnerabilities: body.lookupVulnerabilities !== undefined ? body.lookupVulnerabilities : project.lookupVulnerabilities ?? null,
        ...(body.modelReads !== undefined ? { modelReads: body.modelReads } : {}),
        ...(body.explained !== undefined ? { explained: body.explained } : {}),
        ...(body.keepCurrent !== undefined ? { keepCurrent: body.keepCurrent } : {}),
        updatedAt: nowISO(),
      };

      await store.set('projects', updated.id, updated);
      return reply.status(200).send({ data: await known(updated) });
    } catch (err) {
      return sendError(request, reply, err, 'Failed to update project');
    }
  });

  // Delete project
  // Erases the project's results, decisions and history for everyone: admin only
  app.delete<{ Params: { id: string } }>('/api/v1/projects/:id', { preHandler: [authMiddleware], config: { access: 'admin' } }, async (request, reply) => {
    try {
      const record = await findProject(request.params.id);
      if (!record) {
        return reply.status(404).send({ error: 'Not Found', message: 'Project not found' });
      }
      await projects.forget(record);
      return reply.status(204).send();
    } catch (err) {
      return sendError(request, reply, err, 'Failed to delete project');
    }
  });
}
