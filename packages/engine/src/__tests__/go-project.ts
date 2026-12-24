/** A Go project written to a directory of its own, and read: what the tests of Go share. */

import { afterAll } from 'vitest';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import type { ProjectFacts } from '@recurrsive/core';
import { extractFacts } from '../index.js';

const roots: string[] = [];
afterAll(async () => { await Promise.all(roots.map((root) => rm(root, { recursive: true, force: true }))); });

/** The directory of a project of these files, a module `example.com/shop` when none says otherwise. */
export async function project(files: Record<string, string>): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), 'recurrsive-go-'));
  roots.push(root);
  for (const [path, content] of Object.entries({ 'go.mod': 'module example.com/shop\n\ngo 1.23\n\nrequire github.com/go-chi/chi/v5 v5.1.0\n', ...files })) {
    await mkdir(dirname(join(root, path)), { recursive: true });
    await writeFile(join(root, path), content);
  }
  return root;
}
export const facts = async (files: Record<string, string>): Promise<ProjectFacts> => extractFacts(await project(files), { gitHistory: false });
export const go = (...text: string[]): string => `${text.join('\n')}\n`;
/** A file of a package, with what it imports. */
export const file = (imports: string[], ...body: string[]): string => go('package app', '', `import (${imports.map((i) => `\n\t"${i}"`).join('')}\n)`, '', ...body);
export const routes = (f: Pick<ProjectFacts, 'endpoints'>): string[] => f.endpoints.map((e) => `${e.method} ${e.path} ${e.handler?.split('#').pop() ?? '-'}`);
