/**
 * @module @recurrsive/server/deliveries/webhooks
 *
 * Sending an event to the webhooks that asked for it: signed, tried again
 * when that may help, and logged. What is registered is the routes'
 * (`routes/webhooks.ts`); when something is sent is the dispatcher's
 * (`dispatch.ts`).
 *
 * @packageDocumentation
 */

import { createHmac, randomBytes } from 'node:crypto';
import { decryptSecret } from '../secret-box.js';
import { safeFetch } from '../security/outbound.js';
import { store } from '../store.js';

/** Supported webhook event types. */
export type WebhookEvent =
  | 'analysis.complete'
  | 'analysis.failed'
  | 'opportunity.created'
  | 'opportunity.updated'
  | 'outcome.validated'
  | 'outcome.regressed'
  | 'outcome.grown'
  | 'report.generated';

/** Every event the server emits (see dispatch.ts). */
export const WEBHOOK_EVENTS: readonly WebhookEvent[] = [
  'analysis.complete',
  'analysis.failed',
  'opportunity.created',
  'opportunity.updated',
  'outcome.validated',
  'outcome.regressed',
  'outcome.grown',
  'report.generated',
];

/** A registered webhook configuration. */
export interface WebhookRegistration {
  /** Unique webhook ID. */
  id: string;
  /** Target URL to POST events to. */
  url: string;
  /** Events this webhook subscribes to. */
  events: WebhookEvent[];
  /** Whether the webhook is active. */
  active: boolean;
  /** HMAC signing secret, encrypted with SECRETS_ENCRYPTION_KEY (absent: deliveries are unsigned). */
  secretEnc?: string;
  /** ISO timestamp of creation. */
  created_at: string;
  /** ISO timestamp of last successful delivery. */
  last_delivery_at?: string;
  /** Total delivery count. */
  delivery_count: number;
  /** Count of failed deliveries. */
  failure_count: number;
}

/** Event payload for webhook delivery. */
export interface WebhookPayload {
  /** Event type that triggered the webhook. */
  event: WebhookEvent;
  /** ISO timestamp of the event. */
  timestamp: string;
  /** Event data payload. */
  data: Record<string, unknown>;
}

/** Result returned by {@link deliverWebhook}. */
export interface DeliveryResult {
  /** Whether the HTTP request succeeded (2xx status). */
  success: boolean;
  /** HTTP status code, or `undefined` when the request never completed. */
  status_code?: number;
  /** Wall-clock duration of the delivery attempt in milliseconds. */
  duration_ms: number;
  /** Error message when the delivery failed. */
  error?: string;
  /** Seconds the receiver asked us to wait (Retry-After). */
  retry_after_s?: number;
  /** Attempts made (1 = no retry). */
  attempts?: number;
}

/** A single webhook delivery log entry. */
export interface DeliveryLogEntry {
  attempts?: number;
  webhook_id: string;
  event: WebhookEvent;
  timestamp: string;
  status: 'success' | 'failure';
  response_code?: number;
  /** Duration of the delivery attempt in milliseconds. */
  duration_ms?: number;
  /** Error message when the delivery failed. */
  error?: string;
}

// ---------------------------------------------------------------------------
// Configuration
// ---------------------------------------------------------------------------

/** Delivery timeout in milliseconds (configurable via env). */
const rawTimeout = Number(process.env['RECURRSIVE_WEBHOOK_TIMEOUT_MS']);
const WEBHOOK_TIMEOUT_MS = Number.isNaN(rawTimeout) || rawTimeout <= 0 ? 5000 : rawTimeout;

/** Extra attempts after a retryable failure (network, timeout, 408, 429, 5xx). */
const rawRetries = Number(process.env['RECURRSIVE_WEBHOOK_MAX_RETRIES'] ?? 2);
export const WEBHOOK_MAX_RETRIES = Number.isInteger(rawRetries) && rawRetries >= 0 ? Math.min(rawRetries, 10) : 2;

/** The secret a webhook's deliveries are signed with, if it has one. */
export function signingSecret(hook: WebhookRegistration): string | undefined {
  if (!hook.secretEnc) return undefined;
  try {
    return decryptSecret(hook.secretEnc);
  } catch {
    // The key changed since the secret was saved: send unsigned rather than with a wrong signature
    return undefined;
  }
}

/**
 * Deliver a webhook payload via HTTP POST.
 *
 * - Signs the JSON body with HMAC-SHA256 when a `secret` is provided,
 *   adding an `X-Recurrsive-Signature` header (`sha256=<hex>`).
 * - Enforces a configurable timeout (default 5 000 ms) via
 *   `AbortController`.
 *
 * @param url     - Target URL to POST to.
 * @param secret  - Optional HMAC secret for payload signing.
 * @param payload - The webhook payload object.
 * @param timeoutMs - Request timeout in milliseconds.
 * @returns A {@link DeliveryResult} describing the outcome.
 */
export async function deliverWebhook(
  url: string,
  secret: string | undefined,
  payload: WebhookPayload,
  timeoutMs: number = WEBHOOK_TIMEOUT_MS,
  deliveryId?: string,
): Promise<DeliveryResult> {
  const body = JSON.stringify(payload);
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    'User-Agent': 'Recurrsive-Webhooks/1.0',
    'X-Recurrsive-Event': payload.event,
    ...(deliveryId ? { 'X-Recurrsive-Delivery': deliveryId } : {}),
  };

  // HMAC-SHA256 signature
  if (secret) {
    const signature = createHmac('sha256', secret).update(body).digest('hex');
    headers['X-Recurrsive-Signature'] = `sha256=${signature}`;
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const start = performance.now();

  try {
    const response = await safeFetch(url, {
      method: 'POST',
      headers,
      body,
      signal: controller.signal,
    });

    const duration_ms = Math.round(performance.now() - start);
    const success = response.status >= 200 && response.status < 300;
    const retryAfter = Number(response.headers.get('retry-after'));

    return {
      success,
      status_code: response.status,
      duration_ms,
      ...(!success ? { error: `HTTP ${response.status} ${response.statusText}` } : {}),
      ...(Number.isFinite(retryAfter) && retryAfter > 0 ? { retry_after_s: retryAfter } : {}),
    };
  } catch (err: unknown) {
    const duration_ms = Math.round(performance.now() - start);
    const message =
      err instanceof DOMException && err.name === 'AbortError'
        ? `Request timed out after ${timeoutMs}ms`
        : err instanceof Error
          ? err.message
          : String(err);

    return { success: false, duration_ms, error: message };
  } finally {
    clearTimeout(timer);
  }
}

/** Network errors, timeouts, 408, 429 and 5xx are worth retrying; other 4xx are not. */
function retryable(result: DeliveryResult): boolean {
  if (result.success) return false;
  const code = result.status_code;
  return code === undefined || code === 408 || code === 429 || code >= 500;
}

/**
 * Deliver with retries: exponential backoff (1 s, 4 s, 16 s …, capped at
 * 30 s), honouring Retry-After. The same delivery ID is sent on every
 * attempt so receivers can de-duplicate.
 */
export async function deliverWithRetry(
  url: string,
  secret: string | undefined,
  payload: WebhookPayload,
  options: { maxRetries?: number; sleep?: (ms: number) => Promise<void> } = {},
): Promise<DeliveryResult> {
  const maxRetries = options.maxRetries ?? WEBHOOK_MAX_RETRIES;
  const sleep = options.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const deliveryId = `whd_${randomBytes(8).toString('hex')}`;
  let result: DeliveryResult = { success: false, duration_ms: 0 };
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    result = await deliverWebhook(url, secret, payload, WEBHOOK_TIMEOUT_MS, deliveryId);
    if (!retryable(result) || attempt === maxRetries) return { ...result, attempts: attempt + 1 };
    const backoff = Math.min(30_000, 1000 * 4 ** attempt);
    await sleep(Math.min(30_000, Math.max(backoff, (result.retry_after_s ?? 0) * 1000)));
  }
  return { ...result, attempts: maxRetries + 1 };
}

/**
 * Dispatch a webhook event to all active subscribers.
 *
 * Iterates over every registered webhook, checks if the event type
 * matches, and delivers the payload in parallel. Delivery results
 * are recorded in the `webhook_deliveries` store.
 *
 * @param event - The event type.
 * @param data  - Event-specific payload data.
 */
export async function dispatchWebhookEvent(
  event: WebhookEvent,
  data: Record<string, unknown>,
): Promise<void> {
  const hooks = await store.all<WebhookRegistration>('webhooks');
  const active = hooks.filter((h) => h.active && h.events.includes(event));

  if (active.length === 0) return;

  const payload: WebhookPayload = {
    event,
    timestamp: new Date().toISOString(),
    data,
  };

  await Promise.allSettled(
    active.map(async (hook) => {
      const result = await deliverWithRetry(hook.url, signingSecret(hook), payload);

      // Update counters on the current record (it may have changed meanwhile)
      const current = await store.get<WebhookRegistration>('webhooks', hook.id);
      if (current) {
        current.delivery_count++;
        if (result.success) current.last_delivery_at = new Date().toISOString();
        else current.failure_count++;
        await store.set('webhooks', current.id, current);
      }

      // Record delivery log
      const logEntry: DeliveryLogEntry = {
        webhook_id: hook.id,
        event,
        timestamp: new Date().toISOString(),
        status: result.success ? 'success' : 'failure',
        response_code: result.status_code,
        duration_ms: result.duration_ms,
        error: result.error,
        attempts: result.attempts,
      };
      await store.append('webhook_deliveries', logEntry);
      await store.trim('webhook_deliveries', 5_000);
    }),
  );
}
