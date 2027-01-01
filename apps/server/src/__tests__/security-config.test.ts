import { describe, it, expect } from 'vitest';
import { securityConfigProblems, assertSecureConfig, weakSecretReason, databaseUrlProblem, InsecureConfigError } from '../config/security.js';
import { PRODUCT } from '#core';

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
    ['old dev default', { JWT_SECRET: `${PRODUCT.id}-dev-secret` }, 'JWT_SECRET'],
    ['short secret', { JWT_SECRET: 'abc123' }, 'JWT_SECRET'],
    ['repetitive secret', { JWT_SECRET: 'a'.repeat(64) }, 'JWT_SECRET'],
    ['default encryption key', { SECRETS_ENCRYPTION_KEY: `${PRODUCT.id}-default-encryption-key-32b` }, 'SECRETS_ENCRYPTION_KEY'],
    ['one value for both secrets', { SECRETS_ENCRYPTION_KEY: STRONG }, 'two different values'],
    ['a database URL with the template placeholder', { DATABASE_URL: 'postgresql://postgres:<POSTGRES_PASSWORD>@db:5432/postgres' }, 'DATABASE_URL'],
    ['a database URL with no password', { DATABASE_URL: 'postgresql://postgres@db:5432/postgres' }, 'DATABASE_URL'],
    ['a database password equal to the user name', { DATABASE_URL: 'postgresql://server:server@db:5432/server' }, 'DATABASE_URL'],
    ['wildcard CORS', { CORS_ORIGIN: '*' }, 'CORS_ORIGIN'],
    ['unset CORS', { CORS_ORIGIN: undefined }, 'CORS_ORIGIN'],
  ])('refuses production with %s', (_name, extra, key) => {
    const problems = securityConfigProblems(prod(extra));
    expect(problems.some((p) => p.includes(key))).toBe(true);
    expect(() => assertSecureConfig(prod(extra))).toThrow(InsecureConfigError);
  });

  it('refuses to be one person\'s own where others could reach it, in production or not', () => {
    const personal = { [PRODUCT.setting('PERSONAL')]: '1' };
    for (const env of [prod(personal), { NODE_ENV: 'development', ...personal }, prod({ ...personal, HOST: '0.0.0.0' }), prod({ ...personal, HOST: '127.0.0.1.example.com' })]) {
      expect(securityConfigProblems(env).join(' ')).toContain('HOST must be 127.0.0.1');
    }
    for (const HOST of ['127.0.0.1', 'localhost', '::1']) expect(securityConfigProblems(prod({ ...personal, HOST }))).toEqual([]);
  });

  it('requires the encryption key (repository tokens and the push secret use it)', () => {
    expect(securityConfigProblems(prod({ SECRETS_ENCRYPTION_KEY: undefined })).some((p) => p.startsWith('SECRETS_ENCRYPTION_KEY'))).toBe(true);
  });

  it('does not block development', () => {
    expect(securityConfigProblems({ NODE_ENV: 'development' })).toEqual([]);
  });

  it('accepts a real database URL, and none at all (SQLite)', () => {
    expect(databaseUrlProblem(undefined)).toBeNull();
    expect(databaseUrlProblem('postgresql://server:9f2c41d07ab35e68c1d04f7a@postgres:5432/server')).toBeNull();
    expect(securityConfigProblems(prod({ DATABASE_URL: 'postgresql://server:9f2c41d07ab35e68c1d04f7a@postgres:5432/server' }))).toEqual([]);
    expect(databaseUrlProblem('not a url')).toMatch(/not a URL/);
  });

  it('classifies secrets', () => {
    expect(weakSecretReason(STRONG)).toBeNull();
    expect(weakSecretReason('')).toMatch(/not set/);
  });
});
