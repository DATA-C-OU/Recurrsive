/**
 * @module Governance API
 *
 * The gate, webhooks and the audit trail.
 */

import { apiFetch, apiFetchPage, apiSend, query, seg, type Page } from './client';

// ─── The gate ────────────────────────────────────────────────────────────────

/** An open opportunity the gate fails on or warns about. */
export interface GateHit {
  id: string;
  title: string;
  severity: string;
  category: string;
  rule: string | null;
  /** The severity it reached. */
  threshold: string;
  /** Where that threshold is stated: the project's rules, its category's or its rule's. */
  stated_by: 'project' | 'category' | 'rule';
  /** What reached it: the places the code added to what was there when it was first found, or the opportunity as it stands. */
  because?: 'added' | 'open';
  /** Of `added`: how many places it has at the threshold's severity or above, how many of them were there, and the files that hold what was added. */
  places?: { now: number; were: number; in: string[] };
}

/** Whether the project passes its gate as it stands (`GET /api/v1/gate`). */
export interface Gate {
  verdict: 'pass' | 'fail';
  /** Open opportunities that fail it, in rank order. */
  failing: GateHit[];
  /**
   * Open opportunities it would fail on had the code added them: all they have was there when they were first found.
   * Absent from a server a version behind, which is deployed on its own.
   */
  held?: GateHit[];
  warnings: GateHit[];
  /** Why it does not pass; empty when it does. */
  reasons: string[];
  /** What the rules name that the analysis does not have. */
  notes: string[];
  open: number;
  in_force: { source: 'default' | 'repository' | 'run'; file?: string; problem?: string };
  /** The verdict and the rules in force, each in the sentence every surface says. */
  summary: string;
  rules_summary: string;
  analyzed_at: string;
}

/** `GET /api/v1/gate`: the project's open opportunities judged by its rules, decisions included. */
export function getGate(): Promise<Gate> {
  return apiFetch<Gate>('/api/v1/gate');
}

// ─── Webhooks ────────────────────────────────────────────────────────────────

/** What a webhook is sent: which events, of which projects, and new or grown opportunities from which severity up. */
export interface WebhookSettings {
  /** What it posts: the event as `json`, or a message as a chat service takes it. */
  format: string;
  events: string[];
  min_severity: string;
}

export interface Webhook extends WebhookSettings {
  id: string;
  /** Where it posts, without what would let anyone post there. */
  address: string;
  /** The projects it is about; null for every one. */
  projects: Array<{ id: string; name: string; slug: string }> | null;
  /** What it is sent, in a sentence. */
  sends: string;
  active: boolean;
  /** Whether deliveries carry an HMAC signature; the secret itself is never returned. */
  signed: boolean;
  created_at: string;
  delivery_count: number;
  failure_count: number;
  /** How the latest delivery went; null before the first. */
  last_delivery: { at: string; event: string; status: 'success' | 'failure'; error?: string } | null;
}

/** What a webhook is registered or changed with; what is not given is left to the server, or as it is. */
export type WebhookInput = Partial<WebhookSettings> & { url?: string; projects?: string[] | null; secret?: string; active?: boolean };

export interface WebhookEventType {
  event: string;
  /** What it is one of, as a list names it: "new opportunities". */
  name: string;
  description: string;
  /** It is about opportunities as they are found: `min_severity` holds for it. */
  by_severity: boolean;
}

/** A form deliveries take, with what is sent in it when nobody says. */
export interface WebhookFormat extends WebhookSettings {
  name: string;
  /** How the addresses of the service look, as a regular expression; null for JSON. */
  address: string | null;
  sends: string;
}

export interface WebhookDelivery {
  webhook_id: string;
  event: string;
  timestamp: string;
  status: 'success' | 'failure' | string;
  response_code?: number;
  duration_ms?: number;
  error?: string | null;
}

export interface WebhookTestResult {
  webhook: Webhook;
  delivery: { success: boolean; status_code?: number; duration_ms: number; error?: string };
}

/** `GET /api/v1/webhooks` */
export async function getWebhooks(): Promise<Webhook[]> {
  return (await apiFetchPage<Webhook>('/api/v1/webhooks')).data;
}

/** `GET /api/v1/webhooks/events` */
export function getWebhookEventTypes(): Promise<WebhookEventType[]> {
  return apiFetch<WebhookEventType[]>('/api/v1/webhooks/events');
}

/** `GET /api/v1/webhooks/formats` */
export function getWebhookFormats(): Promise<WebhookFormat[]> {
  return apiFetch<WebhookFormat[]>('/api/v1/webhooks/formats');
}

/** `POST /api/v1/webhooks`: registers it and sends it a test, which its `last_delivery` tells of. */
export function createWebhook(input: WebhookInput & { url: string }): Promise<Webhook> {
  return apiFetch<Webhook>('/api/v1/webhooks', { method: 'POST', body: input });
}

/** `PATCH /api/v1/webhooks/:id` */
export function updateWebhook(id: string, changes: WebhookInput): Promise<Webhook> {
  return apiFetch<Webhook>(`/api/v1/webhooks/${seg(id)}`, { method: 'PATCH', body: changes });
}

/** `DELETE /api/v1/webhooks/:id` */
export function deleteWebhook(id: string): Promise<void> {
  return apiSend(`/api/v1/webhooks/${seg(id)}`, { method: 'DELETE' });
}

/** `POST /api/v1/webhooks/:id/test` — sends a real test delivery and reports the outcome. */
export function testWebhook(id: string): Promise<WebhookTestResult> {
  return apiFetch<WebhookTestResult>(`/api/v1/webhooks/${seg(id)}/test`, { method: 'POST' });
}

/** `GET /api/v1/webhooks/:id/deliveries` */
export async function getWebhookDeliveries(id: string): Promise<WebhookDelivery[]> {
  return (await apiFetchPage<WebhookDelivery>(`/api/v1/webhooks/${seg(id)}/deliveries`)).data;
}

// ─── Audit trail ─────────────────────────────────────────────────────────────

export type AuditAction = 'read' | 'write' | 'delete' | 'auth' | 'admin';

/** One recorded API request, exactly as the server logged it. */
export interface AuditEvent {
  id: string;
  timestamp: string;
  method: string;
  url: string;
  statusCode: number;
  action: AuditAction | string;
  duration_ms: number;
  ip: string;
  userAgent?: string;
  resourceType?: string;
  resourceId?: string;
  userId?: string;
  username?: string;
  role?: string;
}

/** `GET /api/v1/audit` */
export function getAuditLog(
  params: { action?: string; kind?: string; userId?: string; limit?: number; offset?: number } = {},
): Promise<Page<AuditEvent>> {
  return apiFetchPage<AuditEvent>(`/api/v1/audit${query({ ...params })}`);
}
