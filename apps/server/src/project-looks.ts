/**
 * What the server saw of each project when it last looked whether it is
 * current (staying-current.ts does the looking), and whether it looks.
 */

import type { AnalysisSettings } from './analysis-settings.js';
import { store } from './store.js';

/** Where it is kept, by the project's id. */
export const LOOKS = 'project_looks';

/** Why what a project shows is out of date: its code moved, a different version of Recurrsive runs, or what it asked outside is a day old. */
export type OutOfDate = 'moved' | 'upgraded' | 'answers';

/** What the server saw when it last looked at a project. */
export interface Look {
  at: string;
  /**
   * `current`: nothing to do. `analyzed`: it was out of date, and was
   * analyzed again. `resting`: it is out of date, and is analyzed again once
   * it has rested. `unreachable`: its repository did not answer. `failed`:
   * its analysis failed, and is tried again when its code moves, or in a day.
   */
  found: 'current' | 'analyzed' | 'resting' | 'unreachable' | 'failed';
  why: OutOfDate | null;
  /** The same in a sentence. */
  says: string;
}

/** What is remembered of a project from look to look. */
export interface Remembered {
  /** How long the latest analysis the server started by itself took, fetched and all. */
  tookMs?: number;
  /** When an analysis the server started by itself was last left to be explained by a model. */
  explainedAt?: number;
  /** The code and version whose analysis failed, and when. */
  failed?: { of: string; at: number };
}

/** A look as it is kept, with what is remembered beside it. */
export interface KeptLook { look: Look; remembered: Remembered }

/** Whether the server keeps a project current: the project's own choice, else the server's; on unless somebody turned it off. */
export const staysCurrent = (project: { keepCurrent?: boolean | null }, settings: Pick<AnalysisSettings, 'keep_current'>): boolean =>
  project.keepCurrent ?? settings.keep_current ?? true;

/** What the server saw of a project; null before it looked. */
export async function lookOf(projectId: string): Promise<Look | null> {
  return (await store.get<KeptLook>(LOOKS, projectId))?.look ?? null;
}

/** Of every project, by its id. */
export async function allLooks(): Promise<ReadonlyMap<string, Look>> {
  return new Map((await store.entries<KeptLook>(LOOKS)).map(([id, { look }]) => [id, look]));
}
