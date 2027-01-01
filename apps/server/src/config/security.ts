/**
 * @module server/config/security
 *
 * Startup checks for security-relevant configuration. In production the
 * server refuses to start with default, placeholder or weak secrets. Nothing
 * here has a "proceed anyway" override. There are no built-in accounts.
 */

import { PRODUCT } from '#core';
import { isPersonal, PERSONAL } from './personal.js';

/** Values that have shipped in this repository's examples or code. */
const KNOWN_DEFAULTS = new Set([
  'change-me-in-production',
  'your-strong-random-secret-here',
  'secret',
  'changeme',
  'password',
]);

/** Words a real secret, drawn at random, does not hold. */
const IS_PLACEHOLDER = /change[-_ ]?me|placeholder|example|default|\bdev(elopment)?[-_]/i;

const MIN_SECRET_LENGTH = 32;

export class InsecureConfigError extends Error {
  constructor(readonly problems: string[]) {
    super(`Refusing to start with insecure configuration:\n${problems.map((p) => `  - ${p}`).join('\n')}`);
    this.name = 'InsecureConfigError';
  }
}

/** Why `value` is unacceptable as a secret, or null if it is acceptable. */
export function weakSecretReason(value: string | undefined): string | null {
  if (!value) return 'is not set';
  const v = value.trim();
  if (KNOWN_DEFAULTS.has(v.toLowerCase()) || IS_PLACEHOLDER.test(v)) {
    return 'is a placeholder/default value';
  }
  if (v.length < MIN_SECRET_LENGTH) return `is shorter than ${MIN_SECRET_LENGTH} characters`;
  if (new Set(v).size < 10) return 'has too little variety (use e.g. `openssl rand -hex 32`)';
  return null;
}

/** Why a PostgreSQL URL must not be used as it is, or null (also for none: the server then keeps its state in SQLite). */
export function databaseUrlProblem(value: string | undefined): string | null {
  if (!value) return null;
  // A template's placeholder left in place, e.g. postgresql://postgres:<POSTGRES_PASSWORD>@host/db
  if (/[<>]|%3c|%3e/i.test(value)) return 'still holds a placeholder (<…>): put the real value in';
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return 'is not a URL (postgresql://user:password@host:5432/database)';
  }
  const password = decodeURIComponent(url.password);
  if (!password) return 'has no password';
  if (KNOWN_DEFAULTS.has(password.toLowerCase()) || password === url.username || IS_PLACEHOLDER.test(password)) {
    return 'has a default password (use e.g. `openssl rand -hex 24`)';
  }
  return null;
}

export function isProduction(env: NodeJS.ProcessEnv = process.env): boolean {
  return env['NODE_ENV'] === 'production';
}

/** Why a server that is one person's (personal.ts) must not start, or null: it analyzes any folder they can read, so nobody but their own computer may reach it. */
function personalProblem(env: NodeJS.ProcessEnv): string | null {
  if (!isPersonal(env) || /^(?:127(?:\.\d+){3}|localhost|::1)$/.test(env['HOST'] ?? '')) return null;
  return `${PERSONAL} is for one person on their own computer: HOST must be 127.0.0.1 (a server others reach allows folders one by one, with ${PRODUCT.setting('ALLOWED_PATHS')})`;
}

/** Every configuration problem that must block a start: one of a personal server anywhere, the others in production. */
export function securityConfigProblems(env: NodeJS.ProcessEnv = process.env): string[] {
  const own = personalProblem(env);
  const problems: string[] = own ? [own] : [];
  if (!isProduction(env)) return problems;

  const jwt = weakSecretReason(env['JWT_SECRET']);
  if (jwt) problems.push(`JWT_SECRET ${jwt}`);

  // Encrypts repository tokens and the push webhook secret at rest
  const key = weakSecretReason(env['SECRETS_ENCRYPTION_KEY']);
  if (key) problems.push(`SECRETS_ENCRYPTION_KEY ${key}`);

  // One signs sessions, the other encrypts stored secrets: a leak of one must not be a leak of both
  if (!jwt && !key && env['JWT_SECRET']!.trim() === env['SECRETS_ENCRYPTION_KEY']!.trim()) {
    problems.push('JWT_SECRET and SECRETS_ENCRYPTION_KEY must be two different values');
  }

  const database = databaseUrlProblem(env['DATABASE_URL']);
  if (database) problems.push(`DATABASE_URL ${database}`);

  const cors = env['CORS_ORIGIN'];
  if (!cors || cors.split(',').some((o) => o.trim() === '*')) {
    problems.push('CORS_ORIGIN must list the allowed dashboard origins explicitly');
  }

  return problems;
}

/** Throw {@link InsecureConfigError} if the configuration must not start. */
export function assertSecureConfig(env: NodeJS.ProcessEnv = process.env): void {
  const problems = securityConfigProblems(env);
  if (problems.length > 0) throw new InsecureConfigError(problems);
}
