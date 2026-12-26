/**
 * Analysis defaults applied when an analysis request leaves them out
 * (set by admins through PATCH /api/v1/config).
 */

import { store } from './store.js';

export interface AnalysisSettings {
  /** Analyzer IDs to run by default; absent = all. */
  enabled_analyzers?: string[];
  /** Generate LLM explanations by default (requires RECURRSIVE_LLM_API_KEY). */
  enable_reasoning?: boolean;
  /**
   * Ask an advisory database (osv.dev) about what each project's lockfiles
   * install, in every analysis on this server. Off unless an admin turns it
   * on: it sends the names and versions of projects' dependencies to a third
   * party. A repository whose own configuration asks for the lookup
   * (`vulnerabilities.lookup`) gets it either way.
   */
  lookup_vulnerabilities?: boolean;
  /**
   * Keep the lines of code each analysis' results point at, credentials
   * redacted, so that whoever reads a result sees the code. On unless an
   * admin turns it off, which also deletes what was kept; a repository can
   * say no for itself (`output.code`).
   */
  keep_code?: boolean;
  /**
   * Whether people may ask in words, answered by the configured model from
   * what they may read. On wherever a model is configured unless an admin
   * turns it off; without a model there is nothing to turn on.
   */
  assistant?: boolean;
  /**
   * Whether the server keeps projects current by itself: looks at each
   * repository and analyzes again what is out of date (staying-current.ts).
   * On unless an admin turns it off; a project can choose for itself.
   */
  keep_current?: boolean;
  updated_at?: string;
}

const TABLE = 'analysis_settings';
const ID = 'default';

export async function getAnalysisSettings(): Promise<AnalysisSettings> {
  return (await store.get<AnalysisSettings>(TABLE, ID)) ?? {};
}

export async function saveAnalysisSettings(settings: AnalysisSettings): Promise<void> {
  await store.set(TABLE, ID, settings);
}

/** What a project says of being explained: its admin's choice, and whether a model may read it at all. */
interface ToExplain {
  name: string;
  modelReads?: boolean;
  explained?: boolean | null;
}

/** Whether an analysis is explained by a model when its request does not say: the project's own choice, else the server's; never where no model may read it. */
export const isExplained = (project: ToExplain | null | undefined, settings: Pick<AnalysisSettings, 'enable_reasoning'>): boolean =>
  project?.modelReads !== false && (project?.explained ?? settings.enable_reasoning ?? false);

/**
 * Why a request may not ask for the model's reasoning, or null when it may.
 * The setting is an admin's decision about model spend: a request may always
 * turn reasoning off, and may turn it on only where analyses are explained
 * anyway, or when an admin asks.
 */
export async function reasoningRequestRefusal(includeReasoning: boolean | undefined, role: string, project: ToExplain | null): Promise<string | null> {
  if (includeReasoning !== true || role === 'admin' || isExplained(project, await getAnalysisSettings())) return null;
  return project?.explained === false
    ? `Language-model explanations are off for ${project.name}, under its settings: only an admin may ask for them in an analysis of it.`
    : 'Language-model explanations are off on this server (the analysis setting enable_reasoning, under Settings): only an admin may ask for them in an analysis while it is off.';
}
