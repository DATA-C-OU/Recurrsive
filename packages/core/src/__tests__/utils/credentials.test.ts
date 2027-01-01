/**
 * Credentials by where they are written: in every form a text gives a name a
 * value, and none where the value is no credential. Whatever is found is
 * redacted wherever the file's lines are shown.
 */

import { describe, expect, it } from 'vitest';
import { credentialsWritten, isConfiguration, looksLikeRealSecret, namesASecret, saysASecretsName } from '../../utils/credentials.js';
import { redactSecretLines } from '../../utils/secrets.js';

const PW = 'Vq8-rT2xLm9pZ4w';
const names = (text: string, configuration = true): Array<string | null> => credentialsWritten(text.split('\n'), configuration).map((c) => c.name);

/** Each form of a configuration, and what it gives the value to; null for a connection string's. */
const FORMS: ReadonlyArray<readonly [string, string, string | null]> = [
  ['a YAML mapping', `  POSTGRES_PASSWORD: ${PW}`, 'POSTGRES_PASSWORD'],
  ['a quoted YAML value, with a comment', `password: "${PW}" # of the shop`, 'password'],
  ['a bare YAML value, with a comment', `password: ${PW} # of the shop`, 'password'],
  ['a list of a Compose file', `      - MYSQL_ROOT_PASSWORD=${PW}`, 'MYSQL_ROOT_PASSWORD'],
  ['JSON, several to a line', `{ "user": "shop", "password": "${PW}", "port": 5432 }`, 'password'],
  ['TOML', `secret_key = "${PW}"`, 'secret_key'],
  ['properties, by the last part of the name', `spring.datasource.password=${PW}`, 'password'],
  ['an .env file', `export API_KEY=${PW}`, 'API_KEY'],
  ['a Dockerfile, both ways', `ENV DB_PASSWORD=${PW}`, 'DB_PASSWORD'],
  ['a Dockerfile, the older way', `ENV DB_PASSWORD ${PW}`, 'DB_PASSWORD'],
  ['XML elements', `  <password>${PW}</password>`, 'password'],
  ['XML attributes', `<add key="ApiKey" value="${PW}" />`, 'ApiKey'],
  ['the pairs of Kubernetes', `- name: DB_PASSWORD\n  value: "${PW}"`, 'DB_PASSWORD'],
  ['the pairs of ECS', `{ "name": "DB_PASSWORD", "value": "${PW}" }`, 'DB_PASSWORD'],
  ['an address', `DATABASE_URL: postgres://shop:${PW}@db:5432/shop`, null],
  ['a connection string', `"Default": "Server=db;Database=shop;User Id=sa;Password=${PW};Encrypt=True"`, null],
  ['a UUID, as issuers give', 'KEYCLOAK_CLIENT_SECRET=3abff4a7-6649-4bae-a105-9bd1fb52a2cd', 'KEYCLOAK_CLIENT_SECRET'],
  ['a base64 value', 'client_secret: bW9jLmxpYW1nQGhjaW5pbW1pay5ucmVvamI=', 'client_secret'],
];

describe('credentials written in a text', () => {
  it('are on lines that say a secret\'s name, or are a connection string: no other line is tried', () => {
    for (const name of ['password', 'dbPasswd', 'PASSPHRASE', 'client_secret', 'apiKey', 'AUTH-TOKEN', 'signingKey', 'secret_access_key']) {
      expect(namesASecret(name) && saysASecretsName(`  ${name}: value`)).toBe(true);
    }
    expect(saysASecretsName('const total = items.reduce((sum, i) => sum + i.price, 0);')).toBe(false);
    for (const [form, text, name] of FORMS) if (name !== null) expect(text.split('\n').some(saysASecretsName), form).toBe(true);
  });

  it.each(FORMS)('reads %s', (_form, text, name) => {
    expect(names(text)).toEqual([name]);
  });

  it.each(FORMS)('%s is redacted where the file is shown, with nothing left of the value', (_form, text) => {
    const lines = text.split('\n');
    const shown = redactSecretLines(lines, true);
    expect(shown).toHaveLength(lines.length);
    for (const { value } of credentialsWritten(lines, true)) expect(shown.join('\n')).not.toContain(value);
    expect(shown.join('\n')).toContain('… (');
  });

  it('redacts a value with characters a shell would read, which the line forms leave alone', () => {
    const value = '0Y8rMnww$*9VFYE-!Fg1L6t&6lB';
    expect(redactSecretLines([`password: ${value}`, `# the admin has ${value}`], true).join('\n')).not.toContain(value);
  });

  it('says where each stands, once, though two forms read it', () => {
    const text = `password: "${PW}"`;
    expect(credentialsWritten(['a: 1', text], true)).toEqual([{ name: 'password', value: PW, line: 1, column: text.indexOf(PW) }]);
    // A connection string given to a secret's name is its password, not the whole of it
    expect(credentialsWritten([`db_secret: "postgres://shop:${PW}@db/shop"`], true)).toMatchObject([{ name: null, value: PW }]);
  });

  it('in code takes what stands between quotes, in any language', () => {
    for (const line of [`String dbPassword = "${PW}";`, `'password' => '${PW}',`, `password: "${PW}",`, `define('DB_PASSWORD', '${PW}');`]) expect(names(line, false), line).toHaveLength(1);
    for (const line of ['password = request.form.Password1', 'dbPassword: config.dbPassword2,', `password = ${PW}`]) expect(names(line, false), line).toEqual([]);
  });

  it('takes no value that is none: a placeholder, a reference, a template, a hash, a path, a name, this machine\'s', () => {
    for (const line of [
      'password: changeme', 'password: ChangeThis123!', 'SECRET_KEY=your_secret_key_here', 'API_KEY=<your-api-key>', 'encryption_key: 0123456789abcdef0123',
      'password: ${DB_PASSWORD:?}', 'password: $DB_PW_2', 'password: {{ .Values.db.password }}', 'api_key: os.environ/OPENAI_API_KEY', 'api_key: oidc/google/aud', 'auth_token: env(TWILIO_TOKEN_2)',
      'api_key: $(DEPLOY_API_KEY)', 'password: "{db_password_1}"', 'password: !vault |', 'password: ENC[AES256_GCM,data:Tr7o1e,iv:1=]', 'password: %DB_PASSWORD%',
      'password: arn:aws:secretsmanager:eu-west-1:1234:secret:db', 'password: /run/secrets/db_password', 'private_key: ./certs/server.key',
      'password: $2b$12$KIXQ1p3sQw1b0ZfYw0Zf0u', 'password: md5$G2RnRaK0svMB$12a67c3542946460', 'password: pbkdf2_sha256$600000$abc1',
      'hashed_secret: bd564db5d5cc358eb0e3523d3e03041739f230d5', 'ExampleClientSecret: A1B2C3D4E5F6G7H8', 'tmplResetPassword: auth/reset_passwd', 'dataApiKey: .data-api',
      'postgres: postgres://postgres:postgres@db/app', `url: postgres://shop:${PW}@localhost:5432/shop`, 'url: postgres://user:pa55word@host:5432/db',
      '<input type="hidden" name="passwd" value="Bouyadakar4sa">',
      // YAML's anchor and its alias, a word of YAML with a colon in it, an address on the same host, a key made for browsers
      'x-encryption-key: &encryption-key2', 'ENCRYPTION_KEY: *encryption-key2', 'api_key:org_1#read@user:2', 'REFRESH_TOKEN: /api/v1/auth/refreshToken',
      `posthog_api_key: ${['phc', 'Q7wXr2LpK9vN4sTz'].join('_')}`, `stripe_api_key: ${['pk', 'live', 'Q7wXr2LpK9vN4sTz'].join('_')}`,
    ]) expect(names(line), line).toEqual([]);
    // What only begins like one of them is a value
    for (const line of [`password: /${PW}`, `password: "*${PW}!"`, 'password: &Tr0ub4dor.3', `password=${PW}`]) expect(names(line), line).toEqual(['password']);
  });

  it('knows a secret\'s name, and a configuration by its own', () => {
    for (const name of ['password', 'DB_PASSWD', 'clientSecret', 'x-api-key', 'JWT_SECRET_KEY']) expect(namesASecret(name), name).toBe(true);
    for (const name of ['passwordResetUrl', 'secretary', 'Your password', 'tokens', 'encrypted_password']) expect(namesASecret(name), name).toBe(false);
    for (const path of ['.env', 'deploy/.env.production', 'app.env', 'compose.yml', 'config/app.json', 'Dockerfile', 'docker/Dockerfile.api', 'main.tf', 'web.config']) expect(isConfiguration(path), path).toBe(true);
    for (const path of ['src/env.ts', 'README.md', 'schema.sql', 'app.py']) expect(isConfiguration(path), path).toBe(false);
    expect(looksLikeRealSecret('wJalrXUtnFEMI/K7MDENG/bPxRfiCYzz')).toBe(true); // a random value with slashes is no path
  });

  it('takes time linear in a text\'s size, whatever it holds', () => {
    const lines = Array.from({ length: 400 }, (_, i) => ['password: ', 'a.'.repeat(900), ' '.repeat(1900), `name: ${'x'.repeat(1900)}`, '"'.repeat(1900), `${'key="'.repeat(390)}`][i % 6]!);
    const started = performance.now();
    credentialsWritten(lines, true);
    expect(performance.now() - started).toBeLessThan(1000);
  });
});
