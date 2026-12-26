/**
 * A credential is one wherever it is written: in the configuration a system
 * is started with, in a connection string, in a language no extractor reads.
 * Before this, only literals of the four languages that are parsed and keys
 * of known providers were found: a production password in a Compose file, the
 * commonest leak there is, was not.
 */

import { afterAll, describe, it, expect } from 'vitest';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { analyzeProject } from '../index.js';
import type { AnalysisRun } from '../index.js';

const PW = 'Vq8-rT2xLm9pZ4w';
const RULE = 'security.hardcoded-credential';

const roots: string[] = [];
afterAll(async () => { await Promise.all(roots.map((root) => rm(root, { recursive: true, force: true }))); });
async function analyzeFiles(files: Record<string, string>): Promise<AnalysisRun> {
  const root = await mkdtemp(join(tmpdir(), 'recurrsive-written-'));
  roots.push(root);
  for (const [path, content] of Object.entries(files)) {
    await mkdir(dirname(join(root, path)), { recursive: true });
    await writeFile(join(root, path), content);
  }
  return analyzeProject(root, { gitHistory: false, vulnerabilities: false });
}
const found = (run: AnalysisRun) => run.findings.filter((f) => f.metadata?.['rule_id'] === RULE);

/** What the rule says of each file of a project: its severity, and the lines. */
async function said(files: Record<string, string>): Promise<Record<string, string>> {
  const run = await analyzeFiles({ 'README.md': '# Shop\n', ...files });
  return Object.fromEntries(found(run).map((f) => [f.locations[0]!.file, `${f.severity} ${f.locations.map((l) => l.start_line).join(',')}`]));
}

describe('a credential written in a configuration', () => {
  it('is found in every format, on its line, and is medium in a Compose file', async () => {
    expect(await said({
      'compose.yml': `services:\n  db:\n    image: postgres:17.6\n    environment:\n      POSTGRES_PASSWORD: ${PW}\n`,
      'deploy/app.yaml': `env:\n  - name: DB_PASSWORD\n    value: ${PW}\n`,
      '.env.production': `# the shop's\nDB_USER=shop\nDB_PASSWORD=${PW}\n`,
      'config/appsettings.json': `{\n  "ConnectionStrings": {\n    "Default": "Server=db;User Id=sa;Password=${PW};"\n  }\n}\n`,
      'config/application.properties': `spring.datasource.password=${PW}\n`,
      'infra/main.tf': `resource "aws_db_instance" "shop" {\n  password = "${PW}"\n}\n`,
      'config/users.xml': `<user>\n  <password>${PW}</password>\n</user>\n`,
      Dockerfile: `FROM node:24.4.1-alpine\nENV API_KEY=${PW}\nUSER node\n`,
    })).toEqual({
      'compose.yml': 'medium 5', 'deploy/app.yaml': 'high 3', '.env.production': 'high 3', 'config/appsettings.json': 'high 3',
      'config/application.properties': 'high 1', 'infra/main.tf': 'high 2', 'config/users.xml': 'high 2', Dockerfile: 'high 2',
    });
  });

  it('is said by its names, and its value nowhere', async () => {
    const run = await analyzeFiles({ 'config/app.yml': `db:\n  password: ${PW}\nurl: postgres://shop:${PW}x@db/shop\n` });
    const finding = found(run)[0]!;
    expect(finding.description).toContain('config/app.yml writes out 2 credentials: password and the password in a connection string.');
    expect(JSON.stringify([run.findings, run.opportunities])).not.toContain(PW);
  });

  it('is not one in a file that says it is for showing, developing or testing, nor on a line that is a comment', async () => {
    const line = `password: ${PW}\n`;
    expect(await said({
      '.env.example': `DB_PASSWORD=${PW}\n`, 'config/app.sample.yml': line, 'config/dev.yml': line, 'compose.test.yml': line, 'tests/config.yml': line,
      '.github/workflows/ci.yml': `on: push\npermissions: {}\nenv:\n  DB_PASSWORD: ${PW}\n`, 'examples/app/config.yml': line, 'docs/setup.md': `password: "${PW}"\n`,
      'docs/openapi.yml': line, 'locales/tr.json': `{ "password": "${PW}" }\n`, 'config/app.yml': `# password: ${PW}\nuser: shop\n`,
    })).toEqual({});
  });
});

describe('a credential written in code', () => {
  it('is found between quotes in a language no extractor reads', async () => {
    expect(await said({
      'src/Db.java': `class Db {\n  String dbPassword = "${PW}";\n}\n`,
      'config/database.php': `<?php\nreturn [\n  'password' => '${PW}',\n];\n`,
      'app/db.rb': `PASSWORD = '${PW}'\n`,
      'src/lib.rs': `pub fn f() {}\n\n#[cfg(test)]\nmod tests {\n    const PASSWORD: &str = "${PW}";\n}\n`,
    })).toEqual({ 'src/Db.java': 'high 2', 'config/database.php': 'high 3', 'app/db.rb': 'high 1' });
  });

  it('is found in a connection string in every language, once', async () => {
    expect(await said({
      'src/db.ts': `export const url = 'postgres://shop:${PW}@db.shop.io:5432/shop';\n`,
      'app/db.py': `URL = "mongodb+srv://shop:${PW}@cluster0.shop.mongodb.net/shop"\n`,
      'cmd/db.go': `package main\n\nconst dsn = "amqp://shop:${PW}@queue:5672/"\n`,
      'src/local.ts': `export const url = 'postgres://shop:${PW}@localhost:5432/shop';\n`,
      'src/built.ts': 'export const url = (pw: string) => `postgres://shop:${pw}@db/shop`;\n',
    })).toEqual({ 'src/db.ts': 'high 1', 'app/db.py': 'high 1', 'cmd/db.go': 'high 3' });
  });

  it('leaves out what every visitor of a page is meant to get, and the certificate of localhost', async () => {
    const key = `AIza${'SyB3kXv9Qw7Rt2Lm5Np8Zc1Df4Gh6Jk0Ab_'}`;
    const pem = `-----BEGIN PRIVATE KEY-----\n${'MIIEvgIBADANBgkqhkiG9w0BAQEFAASCBKgwggSkAgEAAoIBAQDGRPkmZkzek9X0'}\n-----END PRIVATE KEY-----\n`;
    expect(await said({
      'web/index.html': `<script src="https://maps.googleapis.com/maps/api/js?key=${key}"></script>\n`,
      'web/firebase.js': `export const config = {\n  apiKey: '${key}',\n  authDomain: 'shop.firebaseapp.com',\n};\n`,
      'server/geocode.js': `export const key = '${key}';\n`,
      'certs/localhost.key': pem, 'certs/shop.key': pem,
    })).toEqual({ 'server/geocode.js': 'critical 1', 'certs/shop.key': 'critical 1' });
  });
});
