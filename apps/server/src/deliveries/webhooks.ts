/**
 * @module server/deliveries/webhooks
 *
 * Sending an event to the webhooks that ask for it, each in its form
 * (`formats.ts`): signed, tried again when that may help, and logged. What is
 * registered is the routes' (`routes/webhooks.ts`); what is said of an event
 * is `events.ts`'s, and when one is sent the dispatcher's (`dispatch.ts`).
 *
 * @packageDocumentation
 */

import { createHmac, randomBytes } from 'node:crypto';
import { PRODUCT, createLogger, nowISO } from '#core';
import { decryptSecret, encryptSecret } from '../secret-box.js';
import { safeFetch } from '../security/outbound.js';
import { store } from '../store.js';
import { askedByDefault, partFor, tested, type Asked, type Happening, type WebhookEvent } from './events.js';
import { bodyIn, type WebhookFormat } from './formats.js';

const logger = createLogger({ context: { module: 'webhooks' } });

/** A registered webhook. */
export interface WebhookRegistration extends Asked {
  /** Unique webhook ID. */
  id: string;
  /** Where it posts, encrypted with SECRETS_ENCRYPTION_KEY: a chat service's address is all it takes to post in the channel. */
  addressEnc: string;
  /** The address as it is shown: what would let anyone post there is left out. */
  address: string;
  /** The form of what it is sent: the event as JSON, or a message as a chat service takes it. */
  format: WebhookFormat;
  /** false while its deliveries are paused. */
  active: boolean;
  /** HMAC signing secret, encrypted with SECRETS_ENCRYPTION_KEY (absent: deliveries are unsigned). */
  secretEnc?: string;
  /** ISO timestamp of creation. */
  created_at: string;
  /** Total delivery count. */
  delivery_count: number;
  /** Count of failed deliveries. */
  failure_count: number;
  /** How the latest delivery went; null before the first. */
  last_delivery: { at: string; event: SentEvent; status: 'success' | 'failure'; error?: string } | null;
}

/** An event as it is sent: one a webhook asks for, or a test. */
export type SentEvent = WebhookEvent | 'test';

/** What a webhook that takes JSON is sent. */
export interface WebhookPayload {
  /** What happened. */
  event: SentEvent;
  /** ISO timestamp of the event. */
  timestamp: string;
  /** The project it is about; null for a test. */
  project: { id: string; name: string; slug: string } | null;
  /** The page of the dashboard about it; null when the server does not know where its dashboard is (DASHBOARD_URL). */
  url: string | null;
  /** What the event says. */
  data: Record<string, unknown>;
}

/**
 * An address as it is shown: a path segment long enough to be a token is
 * left out but for its last characters, which tell two channels apart, and
 * so is what a query holds.
 */
export function shownAddress(address: string): string {
  const url = new URL(address);
  const path = url.pathname.split('/').map((part) => (part.length >= 16 ? `…${part.slice(-4)}` : part)).join('/');
  return `${url.protocol}//${url.host}${path === '/' ? '' : path}${url.search ? '?…' : ''}`;
}

/** The two forms an address is kept in. */
export const keptAddress = (address: string): Pick<WebhookRegistration, 'address' | 'addressEnc'> => ({ address: shownAddress(address), addressEnc: encryptSecret(address) });

/** A webhook kept as it was before it had a form: its address in clear, every event sent as JSON. */
type EarlierRegistration = Omit<WebhookRegistration, 'addressEnc' | 'address' | 'format' | 'min_severity' | 'projects' | 'last_delivery'> & { url: string; last_delivery_at?: string };

/** Keep the webhooks registered before as they are kept now (at boot). */
export async function webhooksAsKeptNow(): Promise<void> {
  for (const [id, hook] of await store.entries<WebhookRegistration | EarlierRegistration>('webhooks')) {
    if (!('url' in hook)) continue;
    const { url, last_delivery_at: _last, ...rest } = hook;
    await store.set<WebhookRegistration>('webhooks', id, { ...askedByDefault('json'), ...rest, ...keptAddress(url), format: 'json', last_delivery: null });
  }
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
  event: SentEvent;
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
const rawTimeout = Number(process.env[PRODUCT.setting('WEBHOOK_TIMEOUT_MS')]);
const WEBHOOK_TIMEOUT_MS = Number.isNaN(rawTimeout) || rawTimeout <= 0 ? 5000 : rawTimeout;

/** Extra attempts after a retryable failure (network, timeout, 408, 429, 5xx). */
const rawRetries = Number(process.env[PRODUCT.setting('WEBHOOK_MAX_RETRIES')] ?? 2);
export const WEBHOOK_MAX_RETRIES = Number.isInteger(rawRetries) && rawRetries >= 0 ? Math.min(rawRetries, 10) : 2;

/** What is posted: the body, and what its headers say of it. */
export interface Posted {
  event: SentEvent;
  body: string;
}

/**
 * Post a delivery.
 *
 * - Signs the body with HMAC-SHA256 when a `secret` is provided,
 *   adding an `X-<product>-Signature` header (`sha256=<hex>`).
 * - Enforces a configurable timeout (default 5 000 ms) via
 *   `AbortController`.
 *
 * @param url     - Target URL to POST to.
 * @param secret  - Optional HMAC secret for payload signing.
 * @param posted - The body, and the event it is of.
 * @param timeoutMs - Request timeout in milliseconds.
 * @returns A {@link DeliveryResult} describing the outcome.
 */
export async function deliverWebhook(
  url: string,
  secret: string | undefined,
  { event, body }: Posted,
  timeoutMs: number = WEBHOOK_TIMEOUT_MS,
  deliveryId?: string,
): Promise<DeliveryResult> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    'User-Agent': `${PRODUCT.name}-Webhooks/1.0`,
    [`${PRODUCT.header}Event`]: event,
    ...(deliveryId ? { [`${PRODUCT.header}Delivery`]: deliveryId } : {}),
  };

  // HMAC-SHA256 signature
  if (secret) {
    const signature = createHmac('sha256', secret).update(body).digest('hex');
    headers[`${PRODUCT.header}Signature`] = `sha256=${signature}`;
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
  posted: Posted,
  options: { maxRetries?: number; sleep?: (ms: number) => Promise<void> } = {},
): Promise<DeliveryResult> {
  const maxRetries = options.maxRetries ?? WEBHOOK_MAX_RETRIES;
  const sleep = options.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const deliveryId = `whd_${randomBytes(8).toString('hex')}`;
  let result: DeliveryResult = { success: false, duration_ms: 0 };
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    result = await deliverWebhook(url, secret, posted, WEBHOOK_TIMEOUT_MS, deliveryId);
    if (!retryable(result) || attempt === maxRetries) return { ...result, attempts: attempt + 1 };
    const backoff = Math.min(30_000, 1000 * 4 ** attempt);
    await sleep(Math.min(30_000, Math.max(backoff, (result.retry_after_s ?? 0) * 1000)));
  }
  return { ...result, attempts: maxRetries + 1 };
}

/** What its webhook posts of a happening, in its form; undefined when it does not ask for it. */
function postedBy(hook: WebhookRegistration, happening: Happening, timestamp: string): Posted | undefined {
  const part = partFor(hook, happening);
  if (!part) return undefined;
  const { event, project } = happening;
  const url = happening.url(part);
  const payload: WebhookPayload = { event, timestamp, project: project && { id: project.id, name: project.name, slug: project.slug }, url, data: happening.data(part) };
  return { event, body: bodyIn(hook.format, payload, { ...happening.message(part), url }) };
}

/** Where a webhook posts and what it signs with; null when the key they were saved with has changed. */
function opened(hook: WebhookRegistration): { address: string; secret: string | undefined } | null {
  try {
    return { address: decryptSecret(hook.addressEnc), secret: hook.secretEnc ? decryptSecret(hook.secretEnc) : undefined };
  } catch {
    return null;
  }
}

/** Send one webhook something, and record how that went: in its log, and on the webhook. */
async function deliverTo(hook: WebhookRegistration, posted: Posted, maxRetries?: number): Promise<DeliveryResult> {
  const to = opened(hook);
  const result = to
    ? await deliverWithRetry(to.address, to.secret, posted, maxRetries === undefined ? {} : { maxRetries })
    : { success: false, duration_ms: 0, error: 'Its address cannot be read: SECRETS_ENCRYPTION_KEY has changed since it was saved. Give the address again.' };
  const at = nowISO();
  const status = result.success ? 'success' : 'failure';
  // The current record: it may have changed meanwhile
  const current = await store.get<WebhookRegistration>('webhooks', hook.id);
  if (!current) return result;
  await store.set<WebhookRegistration>('webhooks', current.id, {
    ...current,
    delivery_count: current.delivery_count + 1,
    failure_count: current.failure_count + (result.success ? 0 : 1),
    last_delivery: { at, event: posted.event, status, ...(result.error ? { error: result.error } : {}) },
  });
  await store.append<DeliveryLogEntry>('webhook_deliveries', {
    webhook_id: hook.id, event: posted.event, timestamp: at, status, response_code: result.status_code, duration_ms: result.duration_ms, error: result.error, attempts: result.attempts,
  });
  await store.trim('webhook_deliveries', 5_000);
  return result;
}

/** Tell the active webhooks that ask for it what happened, each in its form, all at once. */
export async function tellWebhooks(happening: Happening): Promise<void> {
  const timestamp = nowISO();
  const hooks = (await store.all<WebhookRegistration>('webhooks')).filter((h) => h.active);
  await Promise.all(hooks.map(async (hook) => {
    try {
      const posted = postedBy(hook, happening, timestamp);
      if (posted) await deliverTo(hook, posted);
    } catch (err) {
      logger.warn(`Delivery of ${happening.event} to webhook ${hook.id} was not recorded: ${err instanceof Error ? err.message : String(err)}`);
    }
  }));
}

/** Send a webhook a test now, active or not, once: whoever asked waits for how it went. */
export async function testWebhook(hook: WebhookRegistration, sends: string): Promise<DeliveryResult> {
  return deliverTo(hook, postedBy(hook, tested(sends), nowISO())!, 0);
}
