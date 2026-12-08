import { describe, it, expect } from 'vitest';
import { REDACTED_KEY_MATERIAL, SECRET_PATTERNS, redactSecretLines, redactSecrets, secretPreview } from '../../utils/secrets.js';

// AWS's documented example key; the private key is assembled here so that no key-shaped text sits in the source
const AWS = 'AKIAIOSFODNN7EXAMPLE';
const GITHUB = `ghp_${'a1B2c3D4e5'.repeat(3)}abcdef`;
const BEGIN = ['-----BEGIN', 'RSA PRIVATE KEY-----'].join(' ');
const END = ['-----END', 'RSA PRIVATE KEY-----'].join(' ');
const MATERIAL = ['MIIEowIBAAKCAQEAu1SU1LfVLPHCozMxH2Mo4lgOEePzNm0tRgeLezV6ffAt0gun', 'VTLw7onLRnrq0IzW7yWR7QkrmBL7jTKEn5uqKhbwKfBstIsbMY2Zkp18gnTxKab'];

describe('redactSecrets', () => {
  it('replaces every token of a known format by its first characters and its length, as the scanner previews it', () => {
    expect(redactSecrets(`const key = '${AWS}'; // prod`)).toBe("const key = 'AKIA… (20 chars)'; // prod");
    expect(redactSecrets(`tokens: ${GITHUB}, ${AWS}`)).toBe(`tokens: ${secretPreview(GITHUB)}, AKIA… (20 chars)`);
    expect(secretPreview(AWS)).toBe('AKIA… (20 chars)');
  });

  it('replaces a quoted value assigned to a secret\'s name, in code and in configuration', () => {
    expect(redactSecrets('const dbPassword = "Sup3r-S3cret-Value";')).toBe('const dbPassword = "Sup3… (18 chars)";');
    expect(redactSecrets('  "apiKey": "k3y-v4lue-0123456789",')).toBe('  "apiKey": "k3y-… (20 chars)",');
    expect(redactSecrets("client_secret: 'abcdefgh12345678'")).toBe("client_secret: 'abcd… (16 chars)'");
    // a value read from elsewhere, a short one and a name that is not a secret's are left as they are
    expect(redactSecrets('const password = process.env.DB_PASSWORD;')).toBe('const password = process.env.DB_PASSWORD;');
    expect(redactSecrets('const password = "";')).toBe('const password = "";');
    expect(redactSecrets('const greeting = "hello there, world";')).toBe('const greeting = "hello there, world";');
  });

  it('keeps a private key\'s header and removes the material after it on the line', () => {
    expect(redactSecrets(`const pem = "${BEGIN}\\n${MATERIAL[0]}\\n${END}";`)).toBe(`const pem = "${BEGIN}${REDACTED_KEY_MATERIAL}${END}";`);
    expect(redactSecrets(`key: "${BEGIN}\\n${MATERIAL[0]}`)).toBe(`key: "${BEGIN}${REDACTED_KEY_MATERIAL}`);
  });

  it('leaves a line without a credential unchanged', () => {
    for (const line of ['export function get() { return 1; }', 'if (pem.startsWith("-----BEGIN")) parse(pem);', '']) expect(redactSecrets(line)).toBe(line);
  });

  it('is the list the engine scans with: one pattern list, global, every kind named', () => {
    expect(SECRET_PATTERNS.every(([, re]) => re.global)).toBe(true);
    expect(new Set(SECRET_PATTERNS.map(([kind]) => kind))).toEqual(new Set(['aws_access_key', 'anthropic_key', 'openai_key', 'github_token', 'stripe_secret_key', 'slack_token', 'google_api_key', 'private_key']));
  });
});

describe('redactSecretLines', () => {
  it('replaces each line of a private key\'s material up to its footer, keeping the line count', () => {
    const lines = ['const pem = `' + BEGIN, MATERIAL[0]!, MATERIAL[1]!, `${END}\`;`, 'export default pem;'];
    const out = redactSecretLines(lines);
    expect(out).toEqual(['const pem = `' + BEGIN, REDACTED_KEY_MATERIAL, REDACTED_KEY_MATERIAL, `${END}\`;`, 'export default pem;']);
    expect(out.join('\n')).not.toContain(MATERIAL[0]!.slice(0, 16));
  });

  it('takes as key material only what looks like it: code that names the header goes on as it is', () => {
    const lines = [`if (text.startsWith('${BEGIN}')) {`, '  return parsePem(text);', '}'];
    expect(redactSecretLines(lines)).toEqual(lines);
  });

  it('redacts token formats on every line', () => {
    expect(redactSecretLines(['a', `b = '${AWS}'`, 'c'])).toEqual(['a', "b = 'AKIA… (20 chars)'", 'c']);
  });
});
