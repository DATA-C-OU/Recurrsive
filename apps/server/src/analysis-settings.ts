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

/**
 * Why a request may not ask for the model's reasoning, or null when it may.
 * The setting is an admin's decision about model spend: a request may always
 * turn reasoning off, and may turn it on only while the setting enables it,
 * or when an admin asks.
 */
export async function reasoningRequestRefusal(includeReasoning: boolean | undefined, role: string): Promise<string | null> {
  if (includeReasoning !== true || role === 'admin') return null;
  if ((await getAnalysisSettings()).enable_reasoning) return null;
  return 'Language-model explanations are off on this server (the analysis setting enable_reasoning, under Settings): only an admin may ask for them in an analysis while it is off.';
}
