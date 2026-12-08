/**
 * @module @recurrsive/core/utils
 *
 * Barrel export for all utility modules.
 *
 * @packageDocumentation
 */

export { generateId, stableId, RECURRSIVE_ID_NAMESPACE, isValidId, qualifiedName } from './id.js';

export { nowISO, toISO, fromISO, durationMs, formatDuration, isOlderThan } from './datetime.js';
export { plural } from './text.js';
export { historyEvidenceOf, commitLine, evidenceLines, repairsItsFiles } from './evidence.js';
export { SECRET_PATTERNS, SECRET_NAME, REDACTED_KEY_MATERIAL, secretPreview, redactSecrets, redactSecretLines } from './secrets.js';

export {
  Logger,
  createLogger,
  type LogLevel,
  type LogEntry,
  type LoggerOptions,
} from './logger.js';

export {
  RecurrsiveError,
  AnalyzerError,
  ReasoningError,
  GraphError,
  ConfigError,
  ValidationError,
} from './errors.js';

export {
  retry,
  contentHash,
  batchProcess,
  type RetryConfig,
} from './async.js';

export {
  sanitizeInput,
  validateEmail,
  validateUrl,
  truncate,
  slugify,
  deepMerge,
  debounce,
} from './validation.js';

export { LRUCache } from './cache.js';
export { calibratedPrecision } from './calibration.js';
export type { RuleFeedback } from './calibration.js';
