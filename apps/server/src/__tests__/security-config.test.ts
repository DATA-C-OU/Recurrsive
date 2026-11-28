import { describe, it, expect } from 'vitest';
import { securityConfigProblems, assertSecureConfig, weakSecretReason, InsecureConfigError } from '../config/security.js';

const STRONG = 'a3f9c1e07b5d42e8961f0c7a2b4d6e8f1a3c5e7092b4d6f8';
const prod = (extra: Record<string, string | undefined>) => ({
  NODE_ENV: 'production',
  JWT_SECRET: STRONG,
  SECRETS_ENCRYPTION_KEY: `${STRONG}x`,
  CORS_ORIGIN: 'https://dashboard.example.test',
  ...extra,
});

describe('startup security configuration', () => {
  it('accepts a strong production configuration', () => {
    expect(securityConfigProblems(prod({}))).toEqual([]);
    expect(() => assertSecureConfig(prod({}))).not.toThrow();
  });

  it.each([
    ['missing JWT secret', { JWT_SECRET: undefined }, 'JWT_SECRET'],
    ['shipped placeholder', { JWT_SECRET: 'change-me-in-production' }, 'JWT_SECRET'],
    ['old dev default', { JWT_SECRET: 'recurrsive-dev-secret' }, 'JWT_SECRET'],
    ['short secret', { JWT_SECRET: 'abc123' }, 'JWT_SECRET'],
    ['repetitive secret', { JWT_SECRET: 'a'.repeat(64) }, 'JWT_SECRET'],
    ['default encryption key', { SECRETS_ENCRYPTION_KEY: 'recurrsive-default-encryption-key-32b' }, 'SECRETS_ENCRYPTION_KEY'],
    ['demo users', { ALLOW_DEMO_USERS: 'true' }, 'ALLOW_DEMO_USERS'],
    ['wildcard CORS', { CORS_ORIGIN: '*' }, 'CORS_ORIGIN'],
    ['unset CORS', { CORS_ORIGIN: undefined }, 'CORS_ORIGIN'],
  ])('refuses production with %s', (_name, extra, key) => {
    const problems = securityConfigProblems(prod(extra));
    expect(problems.some((p) => p.includes(key))).toBe(true);
    expect(() => assertSecureConfig(prod(extra))).toThrow(InsecureConfigError);
  });

  it('requires the encryption key even with enterprise routes off (repository tokens and the push secret use it)', () => {
    expect(securityConfigProblems(prod({ SECRETS_ENCRYPTION_KEY: undefined, ENABLE_ENTERPRISE: 'false' })).some((p) => p.startsWith('SECRETS_ENCRYPTION_KEY'))).toBe(true);
  });

  it('does not block development', () => {
    expect(securityConfigProblems({ NODE_ENV: 'development' })).toEqual([]);
  });

  it('classifies secrets', () => {
    expect(weakSecretReason(STRONG)).toBeNull();
    expect(weakSecretReason('')).toMatch(/not set/);
  });
});
