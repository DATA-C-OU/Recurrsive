/**
 * @module Governance API
 *
 * The gate, webhooks, notifications and the audit trail.
 */

import { apiFetch, apiFetchBody, apiFetchPage, apiSend, query, seg, type Page } from './client';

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
}

/** Whether the project passes its gate as it stands (`GET /api/v1/gate`). */
export interface Gate {
  verdict: 'pass' | 'fail';
  /** Open opportunities that fail it, in rank order. */
  failing: GateHit[];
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

export interface Webhook {
  id: string;
  url: string;
  events: string[];
  active: boolean;
  /** Whether deliveries carry an HMAC signature; the secret itself is never returned. */
  signed: boolean;
  created_at: string;
  delivery_count: number;
  failure_count: number;
}

export interface WebhookEventType {
  event: string;
  description: string;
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
  delivered: boolean;
  webhook_id: string;
  delivery?: { success: boolean; status_code?: number; duration_ms?: number; error?: string };
}

/** `GET /api/v1/webhooks` */
export async function getWebhooks(): Promise<Webhook[]> {
  return (await apiFetchPage<Webhook>('/api/v1/webhooks')).data;
}

/** `GET /api/v1/webhooks/events` */
export async function getWebhookEventTypes(): Promise<WebhookEventType[]> {
  return (await apiFetchPage<WebhookEventType>('/api/v1/webhooks/events')).data;
}

/** `POST /api/v1/webhooks` */
export function createWebhook(input: { url: string; events: string[]; secret?: string }): Promise<Webhook> {
  return apiFetch<Webhook>('/api/v1/webhooks', { method: 'POST', body: input });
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

// ─── Notifications ───────────────────────────────────────────────────────────

/** Slack is the channel events are posted to; other HTTP endpoints are webhooks. */
export type NotificationChannelName = 'slack';

export interface NotificationChannel {
  channel: NotificationChannelName | string;
  description: string;
  configured: boolean;
  config_hint: string;
}

export interface NotificationEntry {
  id: string;
  channel: string;
  message: string;
  sent_at: string;
  status: 'sent' | 'failed' | string;
}

/** `GET /api/v1/notifications/channels` */
export async function getNotificationChannels(): Promise<NotificationChannel[]> {
  return (await apiFetchPage<NotificationChannel>('/api/v1/notifications/channels')).data;
}

/** `GET /api/v1/notifications/history` — most recent deliveries (the server keeps the last 50). */
export function getNotificationHistory(limit?: number): Promise<Page<NotificationEntry>> {
  return apiFetchPage<NotificationEntry>(`/api/v1/notifications/history${query({ limit })}`);
}

/** `POST /api/v1/notifications/test` — answers without an envelope. */
export function testNotificationChannel(
  channel: NotificationChannelName,
  config?: { webhookUrl?: string },
): Promise<{ status: 'sent' | 'failed'; channel: string; message: string; error?: string }> {
  return apiFetchBody('/api/v1/notifications/test', { method: 'POST', body: config ? { channel, config } : { channel } });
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
