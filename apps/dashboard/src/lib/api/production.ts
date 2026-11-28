/**
 * @module Production API
 *
 * A project's production metrics (runtime evidence): its source and the
 * latest read. Scoped to the selected project like every analysis call.
 */

import { apiFetch, apiSend } from './client';

export interface ProductionSource {
  url: string;
  has_token: boolean;
  created_at: string;
  created_by: string;
  updated_at: string;
  updated_by: string;
}

export interface ProductionAlert {
  name: string;
  firing: boolean;
  series: string;
}

export interface ProductionSignals {
  source: string;
  read_at: string;
  ok: boolean;
  error?: string;
  http_status?: number;
  duration_ms: number;
  series_count: number;
  unparsed_lines: number;
  alerts: ProductionAlert[];
  ai_spend?: { usd: number; window: '24h'; series: string[] };
  series: Array<{ key: string; value: number }>;
  series_truncated: boolean;
}

export interface Production {
  project: { id: string; name: string };
  source: ProductionSource | null;
  signals: ProductionSignals | null;
}

/** `GET /api/v1/production` */
export function getProduction(): Promise<Production> {
  return apiFetch<Production>('/api/v1/production');
}

/** `PUT /api/v1/production/source` (admin): saves and reads at once. `token` undefined keeps the saved one on the same origin. */
export function setProductionSource(input: { url: string; token?: string | null }): Promise<Production> {
  return apiFetch<Production>('/api/v1/production/source', { method: 'PUT', body: input });
}

/** `DELETE /api/v1/production/source` (admin) */
export function deleteProductionSource(): Promise<void> {
  return apiSend('/api/v1/production/source', { method: 'DELETE' });
}

/** `POST /api/v1/production/read` (analyst) */
export function readProductionNow(): Promise<ProductionSignals> {
  return apiFetch<ProductionSignals>('/api/v1/production/read', { method: 'POST' });
}
