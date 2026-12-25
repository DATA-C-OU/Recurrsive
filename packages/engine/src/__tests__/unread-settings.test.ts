/**
 * A setting an environment's example offers and nothing reads: found on
 * Recurrsive itself, whose example for Docker offered some twenty of
 * services dropped months before, and on public projects, some of which
 * write down a setting by another name than the one their code reads. Said
 * where the repository shows that nothing reads it, and not where something
 * may without writing its name. A real repository on disk, analyzed whole.
 */

import { afterAll, describe, expect, it } from 'vitest';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { analyzeProject } from '../index.js';

const roots: string[] = [];
afterAll(async () => { await Promise.all(roots.map((root) => rm(root, { recursive: true, force: true }))); });

/** What is said of the settings of a project with these files, one line per example. */
async function said(files: Record<string, string>): Promise<string[]> {
  const root = await mkdtemp(join(tmpdir(), 'recurrsive-unread-'));
  roots.push(root);
  for (const [path, content] of Object.entries({ 'package.json': '{ "name": "service", "private": true }', 'src/server.ts': 'export const url = process.env.DATABASE_URL;\n', ...files })) {
    await mkdir(dirname(join(root, path)), { recursive: true });
    await writeFile(join(root, path), content);
  }
  const { findings } = await analyzeProject(root, { gitHistory: false });
  return findings.filter((f) => f.metadata?.['rule_id'] === 'docs.unread-settings').map((f) => `${f.description.split('\n')[0]} [${f.locations.map((l) => l.start_line).join(', ')}]`).sort();
}

describe('settings written down that nothing reads', () => {
  it('are those no file but a document names, taken or commented out, at the line that offers them', async () => {
    expect(await said({
      '.env.example': '# The database\nDATABASE_URL=postgres://localhost/app\n\nSTATUS_PAGE_ID=\n# export BASELIME_SERVICE="web"\nCOMPOSE_PORT=80\nIMAGE_TAG=\nSEEDED=1\nLOG_LEVEL=info\n',
      'compose.yaml': 'services:\n  app:\n    build: .\n    ports: ["${COMPOSE_PORT}:80"]\n',
      Dockerfile: 'FROM node:22\nARG IMAGE_TAG\n',
      'src/__tests__/seed.test.ts': 'export const seeded = process.env.SEEDED;\n',
      'docs/configuration.md': 'Set `STATUS_PAGE_ID` to the page.\n',
    })).toEqual(['2 settings in .env.example are read by nothing in the repository: STATUS_PAGE_ID, BASELIME_SERVICE. [4, 5]']);
  });

  it('say the name the code reads, when one is near', async () => {
    expect(await said({
      '.env.example': 'UI_BASE_URL_AZURE_OPENAI=\nRATE_LIMIT_TTL=\nOTHER_THING=\n',
      'src/ui.ts': 'export const all = [process.env.UI_BASE_URL_AZURE, process.env.API_RATE_LIMIT_TTL, process.env.THING];\n',
    })).toEqual(['3 settings in .env.example are read by nothing in the repository: UI_BASE_URL_AZURE_OPENAI (the code reads UI_BASE_URL_AZURE), RATE_LIMIT_TTL (the code reads API_RATE_LIMIT_TTL), OTHER_THING. [1, 2, 3]']);
  });

  it.each<[string, Record<string, string>]>([
    ['a dependency reads its own', { '.env.example': 'OTEL_EXPORTER_OTLP_HEADERS=\nTRIGGER_API_URL=\n', 'package.json': '{ "name": "service", "private": true, "dependencies": { "@opentelemetry/sdk-node": "^0.50.0", "@trigger.dev/sdk": "^3.0.0" } }' }],
    ['a dependency of a dependency reads its own', { '.env.example': 'OTEL_EXPORTER_DEBUG=\n', 'package.json': '{ "name": "service", "private": true, "dependencies": { "some-metrics": "1.0.0" } }', 'package-lock.json': JSON.stringify({ name: 'service', lockfileVersion: 3, packages: { '': { name: 'service', dependencies: { 'some-metrics': '1.0.0' } }, 'node_modules/some-metrics': { version: '1.0.0' }, 'node_modules/@opentelemetry/api': { version: '1.9.0' } } }) }],
    ['the runtime reads its own', { '.env.example': 'NODE_TLS_REJECT_UNAUTHORIZED=0\nUV_THREADPOOL_SIZE=8\n' }],
    ['another setting of the example is made of it', { '.env.example': 'HOST_URL=http://localhost\nDATABASE_URL=${HOST_URL}:5432\n' }],
    ['a tool a command fetches reads its own', { '.env.example': 'LINGO_API_KEY=\n', 'package.json': '{ "name": "service", "private": true, "scripts": { "i18n": "npx -y lingo.dev@latest run" } }' }],
    ['a dependency of a language whose manifests are not read may', { '.env.example': 'SIDEKIQ_CONCURRENCY=\n', Gemfile: 'gem "sidekiq", "~> 7"\n' }],
    ['a name is put together at run time', { '.env.example': 'COGNITO_CLIENT_ID=\nLC_PAPER=\nAUTH_GITHUB=\n', 'src/auth.ts': "export const id = (p: string) => process.env[`${p}_CLIENT_ID`];\nexport const locale = Object.keys(process.env).filter((k) => k.startsWith('LC_'));\nexport const on = (p: string) => process.env[`AUTH_${p}`];\n" }],
    ['a configuration class has it as a field, after its prefix', { '.env.example': 'SHOP_SANDBOX_ROOT=\nMAX_UPLOAD_SIZE=\n', 'settings.py': 'from pydantic_settings import BaseSettings, SettingsConfigDict\n\n\nclass Settings(BaseSettings):\n    model_config = SettingsConfigDict(env_prefix="SHOP_")\n    sandbox_root: str = "/tmp"\n    max_upload_size: int = 1\n' }],
    ['a person’s own configuration may refer to any', { '.env.example': 'ANYSCALE_API_KEY=\n', 'src/expand.ts': "export const expanded = (text: string) => text.replace(/\\$\\{(\\w+)\\}/g, (_, name: string) => process.env[name] ?? '');\n" }],
    ['an image built elsewhere is given the file whole', { '.env.example': 'EMBEDDINGS_SIZE=\n', 'compose.yaml': 'services:\n  rag:\n    image: ghcr.io/somebody/rag-api:latest\n    env_file:\n      - .env\n' }],
    ['code of another repository is not here', { '.env.example': 'STATUS_PAGE_ID=\n', '.gitmodules': '[submodule "ee"]\n\tpath = ee\n\turl = https://example.com/ee.git\n' }],
    ['the example is a test’s', { 'tests/e2e/.env.example': 'E2E_STATUS_PAGE=\n' }],
  ])('are not said where %s', async (_why, files) => {
    expect(await said(files)).toEqual([]);
  });

  it('are said when only our own image is given the file, or our own package shares the name', async () => {
    expect(await said({
      '.env.example': 'STATUS_PAGE_ID=\nSHOP_PAGE_COLOR=\n',
      'compose.yaml': 'services:\n  app:\n    image: ghcr.io/org/shop:latest\n    env_file: .env\n',
      'package.json': '{ "name": "shop", "private": true, "workspaces": ["packages/*"], "dependencies": { "@org/shop-core": "workspace:*" } }',
      'packages/core/package.json': '{ "name": "@org/shop-core", "version": "1.0.0" }',
    })).toEqual(['2 settings in .env.example are read by nothing in the repository: STATUS_PAGE_ID, SHOP_PAGE_COLOR. [1, 2]']);
  });
});
