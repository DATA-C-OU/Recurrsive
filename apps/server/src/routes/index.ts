/**
 * @module @recurrsive/server/routes
 *
 * Route registration aggregator. Registers every route group on the
 * Fastify app instance. Every route is part of the open-source server
 * (Apache-2.0): no feature is held back for a paid tier (docs/STRATEGY.md).
 *
 * @packageDocumentation
 */

import type { FastifyInstance } from 'fastify';

import { registerHealthRoutes } from './health.js';
import { registerSetupRoutes } from './setup.js';
import { registerAuthRoutes } from './auth.js';
import { registerUserRoutes } from './users.js';
import { registerInviteRoutes } from './invites.js';
import { registerAnalysisRoutes } from './analysis.js';
import { registerGraphRoutes } from './graph.js';
import { registerTimelineRoutes } from './timeline.js';
import { registerFindingsRoutes } from './findings.js';
import { registerReportRoutes } from './reports.js';
import { registerSnapshotRoutes } from './snapshots.js';
import { registerGateRoutes } from './gate.js';
import { registerGitCredentialRoutes } from './git-credentials.js';
import { registerConnectionRoutes } from './connections.js';
import { registerPushHookRoutes } from './push-hook.js';
import { registerBackupRoutes } from './backups.js';
import { registerWebhookRoutes } from './webhooks.js';
import { registerConfigRoutes } from './config.js';
import { registerNotificationRoutes } from './notifications.js';
import { registerBatchRoutes } from './batch.js';
import { registerAuditRoutes } from './audit.js';
import { registerAnalyticsRoutes } from './analytics.js';
import { registerSearchRoutes } from './search.js';
import { registerExportRoutes } from './export.js';
import { registerProjectRoutes } from './projects.js';
import { registerSchedulingRoutes } from './scheduling.js';
import { registerOpenAPIRoutes } from './openapi.js';
import { registerOpportunityRoutes } from './opportunities.js';
import { registerRuleRoutes } from './rules.js';
import { registerProductionRoutes } from './production.js';
import { registerSSORoutes } from './sso.js';
/**
 * Register all REST API routes on the Fastify application.
 *
 * Route groups:
 * - `/health` — Liveness probe
 * - `/api/v1/auth/*` — Authentication, API keys, and sessions
 * - `/api/v1/opportunities` — Opportunity CRUD and export
 * - `/api/v1/analyze`, `/api/v1/analysis/*` — Analysis management
 * - `/api/v1/graph/*` — Knowledge graph queries
 * - `/api/v1/timeline/*` — Intelligence timeline and trends
 * - `/api/v1/findings/*` — Findings query and detail
 * - `/api/v1/reports/*` — Report generation (markdown, HTML, SARIF, JSON)
 * - `/api/v1/snapshots/*` — Snapshot export/import
 * - `/api/v1/gate` — Whether the project passes its gate as it stands
 * - `/api/v1/webhooks/*` — Webhook management and events
 * - `/api/v1/config` — Configuration management and features
 * - `/api/v1/notifications/*` — Notification channels and history
 * - `/api/v1/batch/*` — Batch analysis management
 * - `/api/v1/audit` — Audit trail events
 * - `/api/v1/analytics/*` — Analytics summary and categories
 * - `/api/v1/search` — Cross-entity keyword search
 * - `/api/v1/export/*` — Data export in JSON, CSV, Markdown
 * - `/api/v1/projects/*` — Project management
 * - `/api/v1/scheduling/*` — Scheduled analysis and cron jobs
 * - `/api/v1/openapi` — OpenAPI specification and docs
 * - `/api/v1/rules`, `/api/v1/outcomes` — Rule catalog/configuration and verified outcomes
 * - `/api/v1/sso/*` — SAML single sign-on (admins configure providers)
 *
 * @param app - The Fastify application instance.
 */
export async function registerRoutes(app: FastifyInstance): Promise<void> {
  await registerHealthRoutes(app);
  await registerSetupRoutes(app);
  await registerAuthRoutes(app);
  await registerUserRoutes(app);
  await registerInviteRoutes(app);
  await registerOpportunityRoutes(app);
  await registerAnalysisRoutes(app);
  await registerGraphRoutes(app);
  await registerTimelineRoutes(app);
  await registerFindingsRoutes(app);
  await registerReportRoutes(app);
  await registerSnapshotRoutes(app);
  await registerGateRoutes(app);
  await registerWebhookRoutes(app);
  await registerGitCredentialRoutes(app);
  await registerConnectionRoutes(app);
  await registerPushHookRoutes(app);
  await registerBackupRoutes(app);
  await registerConfigRoutes(app);
  await registerNotificationRoutes(app);
  await registerBatchRoutes(app);
  await registerAuditRoutes(app);
  await registerAnalyticsRoutes(app);
  await registerSearchRoutes(app);
  await registerExportRoutes(app);
  await registerProjectRoutes(app);
  await registerSchedulingRoutes(app);
  await registerOpenAPIRoutes(app);
  await registerRuleRoutes(app);
  await registerProductionRoutes(app);
  await registerSSORoutes(app);
}
