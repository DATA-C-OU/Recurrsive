/**
 * @module @recurrsive/server/config/security
 *
 * Startup checks for security-relevant configuration. In production the
 * server refuses to start with default, placeholder or weak secrets, or with
 * demo users enabled. Nothing here has a "proceed anyway" override.
 */

/** Values that have shipped in this repository's examples or code. */
const KNOWN_DEFAULTS = new Set([
  'recurrsive-dev-secret',
  'change-me-in-production',
  'your-strong-random-secret-here',
  'recurrsive-default-encryption-key-32b',
  'secret',
  'changeme',
  'password',
]);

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
  if (KNOWN_DEFAULTS.has(v.toLowerCase()) || /change[-_ ]?me|placeholder|example/i.test(v)) {
    return 'is a placeholder/default value';
  }
  if (v.length < MIN_SECRET_LENGTH) return `is shorter than ${MIN_SECRET_LENGTH} characters`;
  if (new Set(v).size < 10) return 'has too little variety (use e.g. `openssl rand -hex 32`)';
  return null;
}

export function isProduction(env: NodeJS.ProcessEnv = process.env): boolean {
  return env['NODE_ENV'] === 'production';
}

/** Every configuration problem that must block a production start. */
export function securityConfigProblems(env: NodeJS.ProcessEnv = process.env): string[] {
  if (!isProduction(env)) return [];
  const problems: string[] = [];

  const jwt = weakSecretReason(env['JWT_SECRET']);
  if (jwt) problems.push(`JWT_SECRET ${jwt}`);

  if (env['ENABLE_ENTERPRISE'] !== 'false') {
    const key = weakSecretReason(env['SECRETS_ENCRYPTION_KEY']);
    if (key) problems.push(`SECRETS_ENCRYPTION_KEY ${key} (required while enterprise routes are enabled)`);
  }

  if (env['ALLOW_DEMO_USERS'] === 'true') {
    problems.push('ALLOW_DEMO_USERS=true: demo accounts (admin/admin, …) are never allowed in production');
  }

  const cors = env['CORS_ORIGIN'];
  if (!cors || cors.split(',').some((o) => o.trim() === '*')) {
    problems.push('CORS_ORIGIN must list the allowed dashboard origin(s) explicitly');
  }

  return problems;
}

/** Throw {@link InsecureConfigError} if the configuration must not start. */
export function assertSecureConfig(env: NodeJS.ProcessEnv = process.env): void {
  const problems = securityConfigProblems(env);
  if (problems.length > 0) throw new InsecureConfigError(problems);
}
