/**
 * Project records: one per analyzed repository. Created by users through
 * POST /api/v1/projects, or automatically when an analysis is started for a
 * repository that has none.
 */

import { createHash } from 'node:crypto';
import * as path from 'node:path';
import type { ProjectFacts } from '@recurrsive/core';
import { canonicalRepository, commitUrl, generateId, hostedRepository, inTextOrder, nowISO } from '@recurrsive/core';
import { engineVersion, type ProjectStanding } from '@recurrsive/engine';
import { store } from './store.js';
import { asOfNow, staysCurrent, type Look } from './project-looks.js';
import type { AnalysisSettings } from './analysis-settings.js';
import { cloneRoot } from './security/paths.js';

export interface ProjectRecord {
  id: string;
  name: string;
  slug: string;
  description: string;
  /** Git URL or local path, as given. */
  repository: string;
  /** The branch analyzed (git URLs only); null = the repository's default branch. */
  branch?: string | null;
  /** Dominant source language of the latest analysis (null before one). */
  language: string | null;
  /** Frameworks detected by the latest analysis. */
  frameworks: string[];
  /** Health score of the latest analysis (null before one). */
  healthScore: number | null;
  /**
   * An admin's choice for this project's lookup of known vulnerabilities
   * (true: always ask, false: never); null or absent: the repository's own
   * configuration decides, then the workspace's setting.
   */
  lookupVulnerabilities?: boolean | null;
  /**
   * Whether a model may read it. false, an admin's choice: no analysis of it
   * is explained by one, and the assistant cannot look into it. Absent or
   * true: it may, where the workspace has a model.
   */
  modelReads?: boolean;
  /**
   * An admin's choice for this project's analyses, whoever or whatever starts
   * them: true, a model explains each; false, none that does not ask for it;
   * null or absent, the server's setting.
   */
  explained?: boolean | null;
  /**
   * Whether the server keeps it current by itself (staying-current.ts):
   * true or false, somebody's choice for this project; null or absent, the
   * server's setting.
   */
  keepCurrent?: boolean | null;
  /** Whether its latest analysis asked something outside the repository (known vulnerabilities), whose answer changes without the code. */
  asksOutside?: boolean;
  lastAnalysis: string | null;
  /** The analysis after it failed, and why: what the project shows is what the one before found. Null or absent once one completes. */
  lastFailure?: { at: string; error: string } | null;
  /**
   * The code that made the latest analysis's findings (the engine's
   * `engineVersion`); absent on a project analyzed before runs recorded it.
   */
  engineVersion?: string | null;
  /**
   * The commit the latest analysis read: a repository that has it is this
   * one, whatever address it was cloned from. Null or absent before one, for
   * a directory without git, and where it was not kept yet.
   */
  commit?: string | null;
  createdAt: string;
  updatedAt: string;
}

/** A project as the API gives it: its record, with what is known of it now. */
export interface ShownProject extends ProjectRecord {
  /** Where its commits are on its repository's host: a commit's id follows it. Null for a directory and a host whose addresses are not known. */
  commitsUrl: string | null;
  /**
   * Whether its latest analysis was made by another version of the engine
   * than the one running: what the project shows is what that version found,
   * and only a new analysis says what this one finds. So was one made before
   * runs recorded their engine.
   */
  engineChanged: boolean;
  /** Whether the server keeps it current by itself: its own `keepCurrent`, or the server's setting where it has none. */
  staysCurrent: boolean;
  /** What the server saw when it last looked whether it is current; null before it did, and where it does not look. */
  look: Look | null;
  lastFailure: { at: string; error: string } | null;
  commit: string | null;
  /** Whether it passes its gate and what its inbox asks, counted; null until it has been analyzed. */
  standing: ProjectStanding | null;
}

/** What is known of a project beside its record: where it stands, the server's settings and what it last saw of it. */
interface KnownOfProject { standing: ProjectStanding | null; settings: Pick<AnalysisSettings, 'keep_current'>; look: Look | null }

export function shown(project: ProjectRecord, { standing, settings, look }: KnownOfProject): ShownProject {
  const host = hostedRepository(project.repository);
  const kept = staysCurrent(project, settings);
  return {
    ...project,
    commitsUrl: host ? commitUrl(host, '') : null,
    engineChanged: project.lastAnalysis !== null && project.engineVersion !== engineVersion(),
    staysCurrent: kept,
    look: kept ? asOfNow(look, project.lastAnalysis) : null,
    lastFailure: project.lastFailure ?? null,
    commit: project.commit ?? null,
    standing,
  };
}

export function slugify(name: string): string {
  return name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'project';
}

/** Whether a repository reference is a git URL (otherwise a local path). */
export function isGitUrl(repository: string): boolean {
  return /^(https?|ssh|git):\/\//i.test(repository) || /^git@/.test(repository);
}

/**
 * Why a git URL cannot be cloned, or null. The one definition every entry
 * point uses: https (http where the deployment allows it), a host, a
 * repository path, no credentials, nothing else. A string that only looks
 * like a URL (`https:/host/../../data`, which a URL parser reads as
 * https://host/data) is refused, never taken for a local path.
 */
export function gitUrlProblem(gitUrl: string): string | null {
  if (/[\x00-\x20\x7f]/.test(gitUrl)) return 'contains spaces or control characters';
  const http = process.env['NODE_ENV'] !== 'production' || process.env['OUTBOUND_ALLOW_HTTP'] === 'true';
  if (!(http ? /^https?:\/\/[^/]/i : /^https:\/\/[^/]/i).test(gitUrl)) return `is not an ${http ? 'http(s)' : 'https'}:// URL`;
  let url: URL;
  try {
    url = new URL(gitUrl);
  } catch {
    return 'is not a URL';
  }
  if (url.username || url.password) return 'holds credentials: remove them; an admin can add a read-only token for its host under Settings → Repository access';
  if (url.pathname === '/' || url.pathname === '') return 'names no repository';
  return null;
}

/**
 * Why a project's repository cannot be used, or null: one with a scheme is a
 * URL and must be one git can clone; only a plain path is a local directory
 * (checked against the allowed roots when it is analyzed).
 */
export function repositoryProblem(repository: string): string | null {
  const scheme = /^[a-z][a-z0-9+.-]*:/i.test(repository) && !/^[a-z]:[\\/]/i.test(repository); // not a Windows drive
  return scheme || isGitUrl(repository) ? gitUrlProblem(repository) : null;
}

/** A branch name git accepts and that cannot be read as an option. */
export function isValidBranch(branch: string): boolean {
  return /^[A-Za-z0-9._/-]{1,200}$/.test(branch) && !branch.startsWith('-') && !branch.includes('..')
    && !branch.endsWith('/') && !branch.endsWith('.lock') && !branch.startsWith('/');
}

/**
 * Whether a project is of this repository and branch, however the address
 * is written: with or without ".git", a trailing slash, in another letter
 * case. A directory is itself.
 */
export function isProjectOf(project: Pick<ProjectRecord, 'repository' | 'branch'>, repository: string, branch?: string | null): boolean {
  if (isGitUrl(project.repository) && isGitUrl(repository)) {
    const [has, asked] = [canonicalRepository(project.repository), canonicalRepository(repository)];
    return has !== null && has === asked && (project.branch ?? null) === (branch ?? null);
  }
  return analysedPathOfProject(project) === analysedPathOf(repository, branch);
}

/**
 * The project a repository and branch already are, when there is one: the
 * one with this very address first, else the oldest written another way.
 */
export async function projectOfRepository(repository: string, branch?: string | null): Promise<ProjectRecord | null> {
  const of = (await store.all<ProjectRecord>('projects')).filter((p) => isProjectOf(p, repository, branch));
  return of.find((p) => p.repository === repository) ?? of.sort((a, b) => inTextOrder(a.createdAt, b.createdAt) || inTextOrder(a.id, b.id))[0] ?? null;
}

/**
 * Where the server analyzes a repository (its clone directory for git URLs).
 * One branch of a repository is its own project, so the branch is part of it.
 */
export function analysedPathOf(repository: string, branch?: string | null): string {
  if (!isGitUrl(repository)) return path.resolve(repository);
  const key = branch ? `${repository}#${branch}` : repository;
  return path.join(cloneRoot(), createHash('sha256').update(key).digest('hex').slice(0, 12));
}

/** Where the server analyzes a project. */
export function analysedPathOfProject(record: Pick<ProjectRecord, 'repository' | 'branch'>): string {
  return analysedPathOf(record.repository, record.branch ?? null);
}

export function newProjectRecord(input: { name: string; repository: string; branch?: string | null; description?: string; slug?: string }): ProjectRecord {
  const now = nowISO();
  return {
    id: generateId(), name: input.name, slug: input.slug ?? slugify(input.name), description: input.description ?? '',
    repository: input.repository, branch: input.branch ?? null, language: null, frameworks: [], healthScore: null, lastAnalysis: null, createdAt: now, updatedAt: now,
  };
}

function dominantLanguage(facts: Pick<ProjectFacts, 'languages'>): string | null {
  const entries = Object.entries(facts.languages).filter(([, n]) => (n ?? 0) > 0).sort((a, b) => (b[1] ?? 0) - (a[1] ?? 0));
  return entries[0]?.[0] ?? null;
}

/** A slug no other project uses: "app", then "app-2", "app-3"... */
export function uniqueSlug(base: string, taken: Iterable<string>): string {
  const used = new Set(taken);
  const root = slugify(base);
  if (!used.has(root)) return root;
  for (let n = 2; ; n++) if (!used.has(`${root}-${n}`)) return `${root}-${n}`;
}

/** Credentials never travel in a repository URL (it is stored, shown and logged). */
export function hasEmbeddedCredentials(repository: string): boolean {
  return /^[a-z][a-z0-9+.-]*:\/\/[^/]*@/i.test(repository);
}

/** The record of a repository, registered when its first analysis starts (so it can be selected while it runs). */
export async function ensureProjectRecord(input: { repository: string; branch?: string | null; analysedPath: string; name: string }): Promise<ProjectRecord> {
  const projects = await store.all<ProjectRecord>('projects');
  const existing = projects.find((p) => analysedPathOfProject(p) === input.analysedPath);
  if (existing) return existing;
  const record = newProjectRecord({
    name: input.name, repository: input.repository, branch: input.branch ?? null, description: '',
    slug: uniqueSlug(input.name, projects.map((p) => p.slug)),
  });
  await store.set('projects', record.id, record);
  return record;
}

/** A project by its id or slug. */
export async function findProject(idOrSlug: string): Promise<ProjectRecord | null> {
  const byId = await store.get<ProjectRecord>('projects', idOrSlug);
  if (byId) return byId;
  return (await store.all<ProjectRecord>('projects')).find((p) => p.slug === idOrSlug) ?? null;
}

/**
 * Find (or register) the project for an analysis and refresh what the
 * analysis detects: its language and frameworks. Every other field is kept
 * as it is: an analysis owns what it detects, and nothing a person set.
 */
export async function upsertProjectForAnalysis(input: { repository: string; analysedPath: string; name: string; facts: Pick<ProjectFacts, 'languages' | 'frameworks'> }): Promise<ProjectRecord> {
  const projects = await store.all<ProjectRecord>('projects');
  const existing = projects.find((p) => analysedPathOfProject(p) === input.analysedPath);
  const base = existing ?? newProjectRecord({ name: input.name, repository: input.repository, description: '' });
  const record: ProjectRecord = { ...base, language: dominantLanguage(input.facts), frameworks: input.facts.frameworks, updatedAt: nowISO() };
  await store.set('projects', record.id, record);
  return record;
}
