/**
 * What two repositories analyzed in production on 2026-12-21 showed the
 * secret and weak-random rules getting wrong, judged location by location
 * against their code. litellm's top opportunity, "Credentials committed to the
 * repository" (critical, 27 locations), held no credential: PEM headers with
 * no key (a constant, a form's placeholder, a redactor's tests), AWS's
 * documented example key, synthetic tokens and test keys in Rust test modules,
 * a sentinel value. Four of cline's five "security tokens from Math.random()"
 * were counts of a model's tokens (`tokensIn`), and its smoke-test runner
 * was read as product code. Each case below is one of theirs, with what must
 * still be reported beside it.
 */

import { describe, it, expect } from 'vitest';
import { looksLikeRealSecret } from '@recurrsive/core';
import { scanSecrets, testRegions, hasKeyMaterial, readsAsIssued } from '../extract/secrets.js';
import { extractTypeScript } from '../extract/typescript.js';
import { roleOf } from '../inventory.js';

/** A key's body as a generator writes it: 64 base64 characters a line. */
const BODY = 'MIIEvgIBADANBgkqhkiG9w0BAQEFAASCBKgwggSkAgEAAoIBAQDGRPkmZkzek9X0GGxUpS00yBkTR9RHh1yXLK0SIoIT9SgyZaP5';
const kinds = (path: string, content: string) => scanSecrets(path, content).map((s) => `${s.kind}${s.inTest ? ' (test)' : ''}`);

describe('a private key is a header with its key', () => {
  it('is reported with its key material, however the source writes it', () => {
    expect(kinds('src/keys.ts', `const key = "-----BEGIN PRIVATE KEY-----\\n${BODY}\\n-----END PRIVATE KEY-----";`)).toEqual(['private_key']);
    expect(kinds('deploy/key.pem', `-----BEGIN RSA PRIVATE KEY-----\n${BODY.slice(0, 64)}\n${BODY.slice(64)}\n-----END RSA PRIVATE KEY-----\n`)).toEqual(['private_key']);
    expect(kinds('src/keys.ts', `const key = "-----BEGIN PRIVATE KEY-----\\n" +\n  "${BODY}";`)).toEqual(['private_key']);
    // An encrypted or PGP key carries headers before its material
    expect(kinds('keys/old.pem', `-----BEGIN RSA PRIVATE KEY-----\nProc-Type: 4,ENCRYPTED\nDEK-Info: AES-128-CBC,3F17F5316E2BAC89\n\n${BODY}\n`)).toEqual(['private_key']);
  });

  it('is not a header alone: a constant, a placeholder, a test of a parser', () => {
    expect(kinds('src/IdJagFormFields.tsx', 'const PEM_HEADER = "-----BEGIN PRIVATE KEY-----";')).toEqual([]);
    expect(kinds('provider_create_fields.json', '{ "placeholder": "-----BEGIN RSA PRIVATE KEY-----\\n...\\n-----END RSA PRIVATE KEY-----" }')).toEqual([]);
    expect(kinds('src/token.rs', 'let s = "-----BEGIN RSA PRIVATE KEY-----\\nbody\\n-----END PRIVATE KEY-----";')).toEqual([]);
    expect(kinds('src/token.rs', 'let s = "-----BEGIN PRIVATE KEY-----\\n-----BEGIN PRIVATE KEY-----\\n-----END PRIVATE KEY-----";')).toEqual([]);
    expect(hasKeyMaterial('-----BEGIN PRIVATE KEY-----\\nabc\\n-----END PRIVATE KEY-----', 27)).toBe(false);
  });
});

describe('a token in a provider\'s format is one an issuer gave', () => {
  it('is not the provider\'s documented example, nor a run of a few characters', () => {
    expect(kinds('policy_templates_backup.json', '"My AWS secret key is AKIAIOSFODNN7EXAMPLE"')).toEqual([]);
    expect(kinds('src/redact.ts', 'const s = "ghp_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"; const a = "AKIAAAAAAAAAAAAAAAAA";')).toEqual([]);
    expect(readsAsIssued('AKIAIOSFODNN7EXAMPLE')).toBe(false);
  });

  it('is reported when it reads as issued', () => {
    // Written in parts, so this file holds no whole token for a scanner to report
    expect(kinds('src/aws.ts', `const id = "${['AKIA', 'Q3EGUD7PSZT5XK4M'].join('')}";`)).toEqual(['aws_access_key']);
    expect(kinds('src/gh.ts', `const t = "${['ghp_', 'R8xKq2Lm9TvWz4NpYc6HbJ0sDfGa1EuQ7iOn'].join('')}";`)).toEqual(['github_token']);
  });
});

describe('test code inside a Rust source file', () => {
  const source = [
    'pub fn verify(pem: &str) -> bool { pem.contains("{") }',
    `const SHIPPED: &str = "-----BEGIN PRIVATE KEY-----\\n${BODY}";`,
    '#[cfg(test)]',
    'mod tests {',
    '    use super::*;',
    "    const BRACE: char = '}';",
    '    // a comment with a } in it',
    `    const RSA_A_PEM: &str = r#"-----BEGIN PRIVATE KEY-----\n${BODY}\n-----END PRIVATE KEY-----"#;`,
    '    #[test]',
    '    fn reads() { assert!(verify(RSA_A_PEM)); }',
    '}',
    `const AFTER: &str = "-----BEGIN PRIVATE KEY-----\\n${BODY}";`,
  ].join('\n');

  it('is the item `#[cfg(test)]` marks, to its closing brace, whatever braces its strings, characters and comments hold', () => {
    const [region] = testRegions('src/verify.rs', source);
    expect(source.slice(region![0], region![1]).trim().endsWith('fn reads() { assert!(verify(RSA_A_PEM)); }\n}')).toBe(true);
    expect(testRegions('src/verify.ts', source)).toEqual([]);
  });

  it('holds test keys: a test\'s fixtures, as in a test file; a key outside it is reported', () => {
    expect(kinds('src/verify.rs', source)).toEqual(['private_key', 'private_key (test)', 'private_key']);
  });
});

describe('a value that names something is not a secret', () => {
  it('is a sentinel as much as an identifier', () => {
    expect(looksLikeRealSecret('__ptu_flat_cost__')).toBe(false);
    expect(looksLikeRealSecret('customer_api_key')).toBe(false);
    expect(looksLikeRealSecret('sk_9fQ2xL7mRt')).toBe(true);
  });
});

describe('a security token from Math.random() is named as one', () => {
  const flagged = (source: string) => extractTypeScript('src/dev/tasks.ts', source).dangerous.filter((d) => d.kind === 'insecure_random_token').map((d) => d.snippet.split(/\s*[:=]/)[0]!.replace(/^(const|let)\s+/, ''));

  it('by a name that ends with its word, never by a count of a model\'s tokens', () => {
    const source = [
      'const usage = { tokensIn: Math.floor(100 + Math.random() * 900), tokensOut: Math.floor(200 + Math.random() * 1800) }',
      'const maxTokens = Math.floor(Math.random() * 4096)',
      'const token = Math.random().toString(36).slice(2)',
      'const resetToken = Math.random().toString(36)',
      'const nonce = Math.random().toString(36).slice(2, 8)',
    ].join('\n');
    expect(flagged(source)).toEqual(['token', 'resetToken', 'nonce']);
  });
});

describe('a directory of tests by any name that says so', () => {
  it('holds tests: smoke tests, unit tests, a model\'s evaluations', () => {
    for (const path of ['evals/smoke-tests/run-smoke-tests.ts', 'packages/app/unit_tests/a.ts', 'evals/cases.ts', 'e2e-tests/login.ts']) {
      expect(roleOf(path, 'typescript'), path).toBe('test');
    }
    for (const path of ['src/latest/index.ts', 'src/contest/a.ts', 'src/testing-library/setup.ts']) {
      expect(roleOf(path, 'typescript'), path).toBe('source');
    }
  });
});
