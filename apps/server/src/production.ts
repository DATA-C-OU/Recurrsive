/**
 * A project's production metrics: the endpoint where its deployment exposes
 * Prometheus metrics (often /metrics), read at every analysis of the project
 * and on demand, through the outbound guard.
 *
 * - One source per project, set by an admin. The token (sent as a bearer) is
 *   stored encrypted and never returned; it is dropped when the URL moves to
 *   another origin, so it is never sent to a host it was not given for.
 * - The latest read is kept per project (`production_signals`) and shown with
 *   the analysis; a run records what it used. A failed read never fails the
 *   analysis: the impact stays unquantified and the read says why.
 * - Deleting the project deletes its source and reads.
 */

import { describeSource, readProductionMetrics, type ProductionSignals } from '#engine';
import { createLogger, nowISO } from '#core';
import { store } from './store.js';
import { decryptSecret, encryptSecret } from './secret-box.js';
import { assertPublicUrl, safeFetch } from './security/outbound.js';

const SOURCES = 'production_sources';
const SIGNALS = 'production_signals';

const logger = createLogger({ context: { component: 'server:production' } });

interface StoredSource {
  projectId: string;
  url: string;
  token: string | null; // encrypted
  createdAt: string;
  createdBy: string;
  updatedAt: string;
  updatedBy: string;
}

export interface ProductionSourceInfo {
  url: string;
  has_token: boolean;
  created_at: string;
  created_by: string;
  updated_at: string;
  updated_by: string;
}

/** What a run records about the production read it used. */
export interface ProductionRunSummary {
  ok: boolean;
  read_at: string;
  source: string;
  error?: string;
  series_count: number;
  alerts_firing: string[];
  ai_spend_usd_24h?: number;
}

export class ProductionSourceError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ProductionSourceError';
  }
}

function info(s: StoredSource): ProductionSourceInfo {
  return { url: s.url, has_token: !!s.token, created_at: s.createdAt, created_by: s.createdBy, updated_at: s.updatedAt, updated_by: s.updatedBy };
}

/** Check a metrics URL: http(s), no credentials in it, an address the outbound guard allows. */
export async function validateMetricsUrl(raw: string): Promise<string> {
  let url: URL;
  try {
    url = new URL(raw.trim());
  } catch {
    throw new ProductionSourceError('Not a URL; give the full address of the metrics, e.g. https://app.example.com/metrics.');
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') throw new ProductionSourceError('Only http and https URLs can be read.');
  if (url.username || url.password) throw new ProductionSourceError('Put the token in the token field, not in the URL.');
  url.hash = '';
  try {
    await assertPublicUrl(url.toString());
  } catch (err) {
    throw new ProductionSourceError(err instanceof Error ? err.message : String(err));
  }
  return url.toString();
}

export async function getProductionSource(projectId: string): Promise<ProductionSourceInfo | null> {
  const s = await store.get<StoredSource>(SOURCES, projectId);
  return s ? info(s) : null;
}

/**
 * Save a project's source. `token`: a string replaces it, null removes it,
 * undefined keeps it only while the URL stays on the same origin.
 */
export async function setProductionSource(projectId: string, input: { url: string; token?: string | null }, by: string): Promise<ProductionSourceInfo> {
  const url = await validateMetricsUrl(input.url);
  const existing = await store.get<StoredSource>(SOURCES, projectId);
  const sameOrigin = !!existing && new URL(existing.url).origin === new URL(url).origin;
  const token = input.token === undefined
    ? (sameOrigin ? existing!.token : null)
    : input.token === null ? null : encryptSecret(input.token);
  const now = nowISO();
  const record: StoredSource = {
    projectId, url, token,
    createdAt: existing?.createdAt ?? now, createdBy: existing?.createdBy ?? by,
    updatedAt: now, updatedBy: by,
  };
  await store.set(SOURCES, projectId, record);
  return info(record);
}

/** Remove the source and its reads; false when there was none. */
export async function deleteProductionSource(projectId: string): Promise<boolean> {
  const had = await store.delete(SOURCES, projectId);
  await store.delete(SIGNALS, projectId);
  return had;
}

export async function latestProductionSignals(projectId: string): Promise<ProductionSignals | null> {
  return store.get<ProductionSignals>(SIGNALS, projectId);
}

/**
 * Read the project's metrics now and keep the result as its latest read.
 * Null when the project has no source. Never throws for a failed read.
 */
/** Whether a project has a source of production metrics: most have none, and nothing is then read or said of it. */
export const hasProductionSource = async (projectId: string): Promise<boolean> => (await store.get<StoredSource>(SOURCES, projectId)) !== null;

export async function readProduction(projectId: string): Promise<ProductionSignals | null> {
  const source = await store.get<StoredSource>(SOURCES, projectId);
  if (!source) return null;
  let token: string | null = null;
  if (source.token) {
    try {
      token = decryptSecret(source.token);
    } catch {
      const signals: ProductionSignals = {
        source: describeSource(source.url), read_at: nowISO(), ok: false,
        error: 'The saved token cannot be decrypted (SECRETS_ENCRYPTION_KEY changed since it was saved); save the token again.',
        duration_ms: 0, series_count: 0, unparsed_lines: 0, alerts: [], series: [], series_truncated: false,
      };
      await store.set(SIGNALS, projectId, signals);
      return signals;
    }
  }
  const signals = await readProductionMetrics(source.url, {
    token,
    // The outbound guard: public addresses only (unless allowed), checked at connect time, no redirects
    fetch: async (url, init) => (await safeFetch(url, init as Parameters<typeof safeFetch>[1])) as unknown as Response,
  });
  if (!signals.ok) logger.warn(`Production metrics of project ${projectId} could not be read: ${signals.error}`);
  await store.set(SIGNALS, projectId, signals);
  return signals;
}

export function summarizeRun(signals: ProductionSignals): ProductionRunSummary {
  return {
    ok: signals.ok,
    read_at: signals.read_at,
    source: signals.source,
    ...(signals.error ? { error: signals.error } : {}),
    series_count: signals.series_count,
    alerts_firing: signals.alerts.filter((a) => a.firing).map((a) => a.name),
    ...(signals.ai_spend ? { ai_spend_usd_24h: signals.ai_spend.usd } : {}),
  };
}
