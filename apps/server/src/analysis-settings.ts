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
