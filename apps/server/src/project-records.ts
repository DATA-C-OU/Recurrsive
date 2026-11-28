/**
 * Project records: one per analysed repository. Created by users through
 * POST /api/v1/projects, or automatically when an analysis is started for a
 * repository that has none.
 */

import { createHash } from 'node:crypto';
import * as path from 'node:path';
import type { ProjectFacts } from '@recurrsive/core';
import { generateId, nowISO } from '@recurrsive/core';
import { store } from './store.js';
import { cloneRoot } from './security/paths.js';

export interface ProjectRecord {
  id: string;
  name: string;
  slug: string;
  description: string;
  /** Git URL or local path, as given. */
  repository: string;
  /** Dominant source language of the latest analysis (null before one). */
  language: string | null;
  /** Frameworks detected by the latest analysis. */
  frameworks: string[];
  /** Health score of the latest analysis (null before one). */
  healthScore: number | null;
  lastAnalysis: string | null;
  createdAt: string;
  updatedAt: string;
}

export function slugify(name: string): string {
  return name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'project';
}

/** Whether a repository reference is a git URL (otherwise a local path). */
export function isGitUrl(repository: string): boolean {
  return /^(https?|ssh|git):\/\//i.test(repository) || /^git@/.test(repository);
}

/** Where the server analyses a repository (its clone directory for git URLs). */
export function analysedPathOf(repository: string): string {
  if (!isGitUrl(repository)) return path.resolve(repository);
  return path.join(cloneRoot(), createHash('sha256').update(repository).digest('hex').slice(0, 12));
}

export function newProjectRecord(input: { name: string; repository: string; description?: string; slug?: string }): ProjectRecord {
  const now = nowISO();
  return {
    id: generateId(), name: input.name, slug: input.slug ?? slugify(input.name), description: input.description ?? '',
    repository: input.repository, language: null, frameworks: [], healthScore: null, lastAnalysis: null, createdAt: now, updatedAt: now,
  };
}

function dominantLanguage(facts: ProjectFacts): string | null {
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
export async function ensureProjectRecord(input: { repository: string; analysedPath: string; name: string }): Promise<ProjectRecord> {
  const projects = await store.all<ProjectRecord>('projects');
  const existing = projects.find((p) => p.repository === input.repository || analysedPathOf(p.repository) === input.analysedPath);
  if (existing) return existing;
  const record = newProjectRecord({
    name: input.name, repository: input.repository, description: 'Registered automatically by an analysis.',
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

/** Find (or register) the project for an analysis and refresh its detected language and frameworks. */
export async function upsertProjectForAnalysis(input: { repository: string; analysedPath: string; name: string; facts: ProjectFacts }): Promise<ProjectRecord> {
  const projects = await store.all<ProjectRecord>('projects');
  const existing = projects.find((p) => p.repository === input.repository || analysedPathOf(p.repository) === input.analysedPath);
  const base = existing ?? newProjectRecord({ name: input.name, repository: input.repository, description: 'Registered automatically by an analysis.' });
  // Only the current fields: records created earlier carried placeholders (settings, framework)
  const record: ProjectRecord = {
    id: base.id, name: base.name, slug: base.slug, description: base.description, repository: base.repository,
    language: dominantLanguage(input.facts), frameworks: input.facts.frameworks,
    healthScore: base.healthScore ?? null, lastAnalysis: base.lastAnalysis ?? null,
    createdAt: base.createdAt, updatedAt: nowISO(),
  };
  await store.set('projects', record.id, record);
  return record;
}
