/**
 * @module @recurrsive/presentation
 *
 * Barrel export for the presentation package.
 *
 * @packageDocumentation
 */

// Reports: one report of an analysis, in every format
export { buildReport, generateReport, REPORT_FILE_TYPES, REPORT_FORMATS, REPORT_SECTIONS } from './reports/index.js';
export type { AnalysisReport, ReportBrief, ReportFormat, ReportInput, ReportOpportunity, ReportOptions, ReportSection } from './reports/index.js';

// Notifications
export type {
  NotificationChannel,
  Notification,
  NotificationPriority,
  DeliveryResult,
} from './notifications/base.js';
export { ConsoleNotificationChannel } from './notifications/console.js';
export { WebhookNotificationChannel } from './notifications/webhook.js';
export type { WebhookConfig } from './notifications/webhook.js';
export { SlackNotifier, SEVERITY_SLACK_COLOR } from './notifications/slack.js';
export type {
  SlackConfig,
  SlackBlock,
  SlackHeaderBlock,
  SlackSectionBlock,
  SlackDividerBlock,
  SlackContextBlock,
  SlackAttachment,
  SlackPayload,
} from './notifications/slack.js';
export { HttpNotifier } from './notifications/http.js';
export type { HttpNotifierConfig } from './notifications/http.js';

// Formatters
export {
  formatTable,
  formatProgressBar,
  formatOpportunities,
  formatOpportunityDetail,
  formatHealthScore,
} from './formatters/terminal.js';
