/**
 * @module @recurrsive/server/report
 *
 * What the server knows of a project's latest analysis, as the input of the
 * one report (`generateReport` in `@recurrsive/presentation`). Every route
 * that renders a report or an export of an analysis (reports, exports,
 * schedules) builds it here, so they all say the same things.
 */

import type { ReportInput } from '@recurrsive/presentation';
import { findProject } from './project-records.js';
import type { ServerState } from './state.js';

/** The report input of the state's latest analysis, or null before one. Decisions are as they are now. */
export async function reportInputOf(state: ServerState, options: { title?: string } = {}): Promise<ReportInput | null> {
  const cache = state.getAnalysisCache();
  if (!cache) return null;
  const id = state.getProjectId();
  const record = id ? await findProject(id) : null;
  return {
    project: {
      name: record?.name ?? state.getProjectInfo().name,
      repository: record?.repository ?? state.getRepository(),
      branch: record?.branch ?? null,
      commit: cache.commit ?? null,
    },
    analyzedAt: cache.analyzedAt,
    findings: cache.findings,
    code: (await state.codeSource()).kept ?? null,
    opportunities: state.getOpportunities().list(),
    coverage: cache.coverage ?? null,
    gate: cache.gate ?? null,
    brief: cache.brief ?? null,
    ...(options.title ? { title: options.title } : {}),
  };
}

