/**
 * Project records: one per analyzed repository. Created by users through
 * POST /api/v1/projects, or automatically when an analysis is started for a
 * repository that has none.
 */

import { createHash } from 'node:crypto';
import * as path from 'node:path';
import type { ProjectFacts } from '@recurrsive/core';
import { commitUrl, generateId, hostedRepository, nowISO } from '@recurrsive/core';
import { engineVersion } from '@recurrsive/engine';
import { store } from './store.js';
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
  lastAnalysis: string | null;
  /**
   * The code that made the latest analysis's findings (the engine's
   * `engineVersion`); absent on a project analyzed before runs recorded it.
   */
  engineVersion?: string | null;
  createdAt: string;
  updatedAt: string;
}

/**
 * A project as the API gives it: its record, where its commits are on its
 * repository's host (`commitsUrl`: a commit's id follows it; null for a
 * directory and a host whose addresses are not known), and whether its
 * latest analysis was made by another version of the engine than the one
 * running. When it was, what the project shows is what that version found, and only a new
 * analysis says what this one finds. A project analyzed before runs recorded
 * their engine was made by another one.
 */
export function shown<P extends ProjectRecord>(project: P): P & { commitsUrl: string | null; engineChanged: boolean } {
  const host = hostedRepository(project.repository);
  return { ...project, commitsUrl: host ? commitUrl(host, '') : null, engineChanged: project.lastAnalysis !== null && project.engineVersion !== engineVersion() };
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
 * Where the server analyses a repository (its clone directory for git URLs).
 * One branch of a repository is its own project, so the branch is part of it.
 */
export function analysedPathOf(repository: string, branch?: string | null): string {
  if (!isGitUrl(repository)) return path.resolve(repository);
  const key = branch ? `${repository}#${branch}` : repository;
  return path.join(cloneRoot(), createHash('sha256').update(key).digest('hex').slice(0, 12));
}

/** Where the server analyses a project. */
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
    name: input.name, repository: input.repository, branch: input.branch ?? null, description: 'Registered automatically by an analysis.',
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
  const base = existing ?? newProjectRecord({ name: input.name, repository: input.repository, description: 'Registered automatically by an analysis.' });
  const record: ProjectRecord = { ...base, language: dominantLanguage(input.facts), frameworks: input.facts.frameworks, updatedAt: nowISO() };
  await store.set('projects', record.id, record);
  return record;
}
