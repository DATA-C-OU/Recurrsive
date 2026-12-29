/**
 * @module server/config/limits
 *
 * The server's resource limits, each from one environment variable with a
 * default that is right without configuration. A value that is set must be a
 * whole number at or above the variable's minimum (and at or below its
 * maximum, where it has one): anything else stops the
 * server at boot with the variable named (`assertLimits`), rather than
 * running with a limit nobody chose. Limits are read when they are applied,
 * so a change takes effect at the next restart and tests can set their own.
 */

import { PRODUCT, listed, LOG_LEVELS } from '#core';

export interface LimitSpec {
  /** The environment variable. */
  env: string;
  /** The value when the variable is unset or empty. */
  fallback: number;
  /** The smallest value allowed. */
  min: number;
  /** The largest value allowed, where the server could not keep a larger one. */
  max?: number;
  /** What it limits, for the error message. */
  what: string;
}

export const LIMITS = {
  /** Model tokens (read and written) one UTC day may use, across every project. 0: no limit. */
  llmDailyTokens: { env: PRODUCT.setting('LLM_DAILY_TOKENS'), fallback: 3_000_000, min: 0, what: 'model tokens per UTC day (0: no limit)' },
  /** Analyses waiting behind the running one (people's, schedules', pushes'). */
  maxQueuedAnalyses: { env: PRODUCT.setting('MAX_QUEUED_ANALYSES'), fallback: 20, min: 1, what: 'analyses waiting for their turn' },
  /** Minutes one job (an analysis, the rules asked about a fix) may run before it is stopped. */
  maxJobMinutes: {
    env: PRODUCT.setting('MAX_JOB_MINUTES'),
    fallback: 30,
    min: 1,
    // A timer holds at most 2^31 - 1 ms, about 24.8 days: past it Node runs the timer at once.
    max: 35_000,
    what: 'minutes an analysis may run',
  },
  /** Memory one job may use, in megabytes. 0: half of what the machine or the container has, and 2,048 at least (jobs.ts). */
  maxJobMemoryMb: { env: PRODUCT.setting('MAX_JOB_MEMORY_MB'), fallback: 0, min: 0, what: 'megabytes of memory an analysis may use (0: half of the machine\'s)' },
  /** Size of a cloned repository's checkout, in megabytes (without .git). */
  maxRepositoryMb: { env: PRODUCT.setting('MAX_REPOSITORY_MB'), fallback: 2048, min: 1, what: 'megabytes of a cloned repository' },
  /** Files in a cloned repository's checkout (without .git). */
  maxRepositoryFiles: { env: PRODUCT.setting('MAX_REPOSITORY_FILES'), fallback: 200_000, min: 1, what: 'files of a cloned repository' },
  /** Event stream connections open at once for one account. */
  maxSocketsPerAccount: { env: PRODUCT.setting('MAX_SOCKETS_PER_ACCOUNT'), fallback: 20, min: 1, what: 'event stream connections per account' },
  /** Event stream connections open at once on the server. */
  maxSockets: { env: PRODUCT.setting('MAX_SOCKETS'), fallback: 1000, min: 1, what: 'event stream connections on the server' },
} as const satisfies Record<string, LimitSpec>;

export type LimitName = keyof typeof LIMITS;

/** Why a limit's value is refused, or null when it is acceptable (or unset). */
export function limitProblem(spec: LimitSpec, env: NodeJS.ProcessEnv = process.env): string | null {
  const raw = env[spec.env];
  if (raw === undefined || raw.trim() === '') return null;
  const value = Number(raw.trim());
  if (!/^\d+$/.test(raw.trim()) || !Number.isSafeInteger(value)) return `${spec.env} must be a whole number (${spec.what}); it is "${raw}"`;
  if (value < spec.min) return `${spec.env} must be at least ${spec.min} (${spec.what}); it is ${value}`;
  if (spec.max !== undefined && value > spec.max) return `${spec.env} must be at most ${spec.max} (${spec.what}); it is ${value}`;
  return null;
}

/** The value of a limit now: the variable's, or the default when unset. Invalid values are refused at boot. */
export function limit(name: LimitName, env: NodeJS.ProcessEnv = process.env): number {
  const spec: LimitSpec = LIMITS[name];
  const raw = env[spec.env];
  if (raw === undefined || raw.trim() === '' || limitProblem(spec, env)) return spec.fallback;
  return Number(raw.trim());
}

/** Every limit set to a value that is not one, and a level of the log that is none. */
export function limitProblems(env: NodeJS.ProcessEnv = process.env): string[] {
  const level = env['LOG_LEVEL'];
  const noLevel = level !== undefined && level !== '' && !LOG_LEVELS.some((l) => l === level);
  return [
    ...Object.values(LIMITS).flatMap((spec) => limitProblem(spec, env) ?? []),
    ...(noLevel ? [`LOG_LEVEL must be ${listed(LOG_LEVELS, 'or')}; it is "${level}"`] : []),
  ];
}

export class LimitConfigError extends Error {
  constructor(readonly problems: string[]) {
    super(`Refusing to start with invalid settings:\n${problems.map((p) => `  - ${p}`).join('\n')}`);
    this.name = 'LimitConfigError';
  }
}

/** Throw {@link LimitConfigError} when a limit is set to something that is not one. */
export function assertLimits(env: NodeJS.ProcessEnv = process.env): void {
  const problems = limitProblems(env);
  if (problems.length > 0) throw new LimitConfigError(problems);
}
