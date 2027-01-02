/**
 * @module core/utils
 *
 * Barrel export for all utility modules.
 *
 * @packageDocumentation
 */

export { generateId, stableId, ID_NAMESPACE } from './id.js';

export { nowISO, formatRunTime } from './datetime.js';
export { counted, hoursSaid, listed, plural } from '../words.js';
export { effortSaid, estimated, versionBefore, isPreRelease, inVersionRanges, firstVersionOutside } from './text.js';
export { historyEvidenceOf, commitLine, evidenceLines, repairsItsFiles } from './evidence.js';
export { COMPLEX, SCREEN_LINES, COMPLEX_AT_ANY_LENGTH, isComplexFunction } from './complexity.js';
export { SECRET_PATTERNS, REDACTED_KEY_MATERIAL, secretPreview, redactSecrets, redactSecretLines } from './secrets.js';
export { credentialsWritten, isConfiguration, looksLikeRealSecret, namesASecret, SECRET_NAME, type WrittenCredential } from './credentials.js';

export {
  Logger,
  createLogger,
  logLevel,
  LOG_LEVELS,
  type LogLevel,
  type LogEntry,
  type LoggerOptions,
} from './logger.js';

export {
  ProductError,
  ReasoningError,
  GraphError,
  ConfigError,
} from './errors.js';

export { batchProcess, turn } from './async.js';
export { inListingOrder, inTextOrder, ruleOfFinding } from './order.js';
export { schemaFields, schemaMismatches, schemaWords, type SchemaField } from './schema.js';
export { addUnder, appendAll, largest } from './lists.js';
export { ANY_ITEM, ANY_NAME, isItem, leftAfterReading } from './value-path.js';

export { calibratedPrecision, judgedPrecision } from './calibration.js';
export type { Judged, RuleFeedback } from './calibration.js';
export { knownName, namesOf, type KnownName } from './known-as.js';
export { rulePage } from './site.js';
export { azureRepository, canonicalRepository, cloneAddress, type AzureRepository } from './repository.js';
export { Laps } from './laps.js';
