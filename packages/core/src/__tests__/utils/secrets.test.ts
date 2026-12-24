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
    // never more than a quarter of it: four characters of a short password are half of it
    expect(secretPreview('Admin_123')).toBe('Ad… (9 chars)');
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

describe('what a review found the redaction missed', () => {
  it('redacts an unquoted value in a .env, YAML or properties line, and the names providers use', () => {
    expect(redactSecrets('AWS_SECRET_ACCESS_KEY=wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY')).toBe('AWS_SECRET_ACCESS_KEY=wJal… (40 chars)');
    expect(redactSecrets('export DB_PASSWORD=hunter2hunter2 # local only')).toBe('export DB_PASSWORD=hun… (14 chars) # local only');
    expect(redactSecrets('  api_key: abcdefgh12345678')).toBe('  api_key: abcd… (16 chars)');
    expect(redactSecrets("SECRET_KEY = 'django-insecure-abcdefghijklmnop'")).toBe("SECRET_KEY = 'djan… (32 chars)'");
    expect(redactSecrets('aws_secret_access_key = "wJalrXUtnFEMI/K7MDENG"')).toBe('aws_secret_access_key = "wJal… (21 chars)"');
  });

  it('redacts a long value, and the password in a connection string', () => {
    const jwt = `eyJ${'a'.repeat(300)}`;
    expect(redactSecrets(`accessToken = "${jwt}"`)).toBe('accessToken = "eyJa… (303 chars)"');
    expect(redactSecrets('DATABASE_URL=postgres://app:s3cr3tpw@db:5432/app')).toBe('DATABASE_URL=postgres://app:s3… (8 chars)@db:5432/app');
    expect(redactSecrets('url: "mongodb+srv://${USER}:${PASS}@cluster"')).toBe('url: "mongodb+srv://${USER}:${PASS}@cluster"');
  });

  it('leaves code and references alone: they are not credentials, and the model needs to read them', () => {
    for (const line of [
      '  password: req.body.password,',
      'const password = await hash(input);',
      'DB_PASSWORD=${DB_PASSWORD_FROM_VAULT}',
      'apiKey: process.env.OPENAI_API_KEY',
      "fetch(url, { credentials: 'same-origin' })",
    ]) expect(redactSecrets(line)).toBe(line);
  });

  it('redacts the short last line of a key\'s material', () => {
    const lines = ['-----BEGIN OPENSSH PRIVATE KEY-----', 'b3BlbnNzaC1rZXktdjEAAAAABG5vbmUAAAAEbm9uZQAAAAAAAAABAAAAMwAAAAtzc2gtZW', 'QyNTUxOQ==', '-----END OPENSSH PRIVATE KEY-----'];
    expect(redactSecretLines(lines)).toEqual([lines[0], REDACTED_KEY_MATERIAL, REDACTED_KEY_MATERIAL, lines[3]]);
  });

  it('takes time linear in a line\'s length, whatever the line holds', () => {
    const lines = [
      `${'a'.repeat(100_000)} = 1`, // a long name run before an assignment
      `blob = "${'ab'.repeat(50_000)}"`, // a long quoted value
      `${'a.'.repeat(50_000)}://x`, // scheme characters before a URL
      `${'sk-aaaa'.repeat(15_000)}`, // token prefixes over and over
    ];
    const started = performance.now();
    for (const line of lines) redactSecrets(line);
    redactSecretLines(['-----BEGIN PRIVATE KEY-----', 'MIIEvQIBADANBgkqhkiG9w0BAQEFAASCBKcwggSjAgEAAoIBAQC7', `${'+'.repeat(100_000)}!`]);
    expect(performance.now() - started).toBeLessThan(500); // quadratic, these took seconds to minutes
  });
});

describe('a credential elsewhere in the file', () => {
  it('is redacted wherever it stands, once it was recognized on one line', () => {
    expect(redactSecretLines(['password: "Admin_123",', '// "password": "$2a$10$abcdefghijklmnop", // Admin_123', 'login("admin", "Admin_123")'])).toEqual([
      'password: "Ad… (9 chars)",',
      '// "password": "$2a$… (23 chars)", // Ad… (9 chars)',
      'login("admin", "Ad… (9 chars)")',
    ]);
  });

  it('is looked for only when it is not also a word: a password that reads "password" is everywhere in a file', () => {
    expect(redactSecretLines(['password = "changeme"', 'if (value === "changeme") refuse("changeme");'])).toEqual(['password = "ch… (8 chars)"', 'if (value === "changeme") refuse("changeme");']);
  });

  it('one that begins another does not cut it', () => {
    expect(redactSecretLines(['api_key = "abcd1234"', 'secret_key = "abcd1234efgh5678"', '// abcd1234efgh5678 abcd1234'])).toEqual([
      'api_key = "ab… (8 chars)"', 'secret_key = "abcd… (16 chars)"', '// abcd… (16 chars) ab… (8 chars)',
    ]);
  });

  it('takes time linear in the file, however many it holds', () => {
    const lines = Array.from({ length: 20_000 }, (_, i) => `password = "Secret_${i}_value" // Secret_${i % 50}_value`);
    const start = performance.now();
    expect(redactSecretLines(lines)[7]).toBe('password = "Sec… (14 chars)" // Sec… (14 chars)');
    expect(performance.now() - start).toBeLessThan(3_000);
  });
});

describe('what is not a credential', () => {
  it('a template\'s expression is code', () => {
    for (const line of ["password = '${hash(input || \"\")}'", 'password: "{{ .Values.password }}"', "password: '%(password)s'", 'secret: "<%= ENV[:x] %>"']) expect(redactSecrets(line)).toBe(line);
  });
});
