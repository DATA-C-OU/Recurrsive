/**
 * A literal given to a name is a credential when the name is a secret's and
 * the value reads as a real one. A phrase is not a name ("Your password" as
 * a catalog's key is a label), and a word is a word in every script: an
 * accented letter is a letter, not a symbol. Found on a product's Turkish
 * catalog, where the translation of "Your password" was reported as a
 * committed credential at high severity.
 */

import { describe, it, expect } from 'vitest';
import { extractTypeScript } from '../extract/typescript.js';
import { extractPython } from '../extract/python.js';

const lineOf = (source: string, marker: string): number => source.split('\n').findIndex((l) => l.includes(marker)) + 1;

describe('what is said to people is not a credential', () => {
  it('reads catalogs of every language as words, and still finds a password written in the code', () => {
    const source = [
      'export const tr = {',
      "  'Your password': 'Parolanız',",
      "  'Password': 'Şifre-Onayı',",
      "  passwordLabel: 'Contraseña',",
      "  password_hint: 'Kennwörter',",
      "  apiKeyTitle: 'مفتاح-الواجهة',",
      "  secretWord: 'L’accès',",
      '}',
      "const dbPassword = 'Tr0ub4dor&3xK' // written in the code",
      "const config = { apiKey: 'q7Lw9zR2pXv8Kd3M' } // written in the code too",
      "const labels = { 'API key for billing': 'q7Lw9zR2pXv8Kd3M' } // a phrase names nothing, whatever it holds",
    ].join('\n');
    const found = extractTypeScript('src/locales/tr.ts', source).secrets.filter((s) => s.kind === 'password_assignment').map((s) => s.loc.line);
    expect(found).toEqual([lineOf(source, 'dbPassword'), lineOf(source, 'apiKey:')]);
  });

  it('holds in Python too', () => {
    const source = [
      'password_label = "Parolanız"',
      'api_key_title = "Schlüsselwörter"',
      'db_password = "Tr0ub4dor&3xK"',
    ].join('\n');
    const found = extractPython('app/labels.py', source).secrets.filter((s) => s.kind === 'password_assignment').map((s) => s.loc.line);
    expect(found).toEqual([3]);
  });
});

describe('what names a kind of thing, or says where something is, is not a credential', () => {
  // Found on a proxy's OAuth module: the token type RFC 8693 registers, in a constant named for it, reported at high severity
  it('reads a URN as a name, and an address as a credential only when one is written in it', () => {
    const python = [
      'SUBJECT_TOKEN_TYPE_ACCESS_TOKEN: Final = "urn:ietf:params:oauth:token-type:access_token"',
      '_JWT_BEARER_SECRET_GRANT = "urn:ietf:params:oauth:grant-type:jwt-bearer"',
      'cache_password_url = "redis://cache.internal:6379/0"',
      'queue_secret = "amqps://broker.internal/Jobs-2"',
      'database_secret = "postgresql://app:Xk29fLq8ZpW3@db.internal:5432/app"',
      'db_password = "Tr0ub4dor&3xK"',
    ].join('\n');
    const inPython = extractPython('app/oauth.py', python).secrets.filter((s) => s.kind === 'password_assignment').map((s) => s.loc.line).sort((a, b) => a - b);
    expect(inPython).toEqual([lineOf(python, 'database_secret'), lineOf(python, 'db_password')]);

    const typescript = [
      "export const SUBJECT_TOKEN_TYPE = 'urn:ietf:params:oauth:token-type:access_token';",
      "const samlTokenProfile = 'urn:oasis:names:tc:SAML:2.0:assertion';",
      "const cachePassword = 'rediss://cache.internal:6380/1';",
      "const databaseSecret = 'mongodb+srv://app:Xk29fLq8ZpW3@cluster0.prod.internal/app';",
    ].join('\n');
    const inTypeScript = extractTypeScript('src/oauth.ts', typescript).secrets.filter((s) => s.kind === 'password_assignment').map((s) => s.loc.line);
    expect(inTypeScript).toEqual([lineOf(typescript, 'databaseSecret')]);
  });
});

