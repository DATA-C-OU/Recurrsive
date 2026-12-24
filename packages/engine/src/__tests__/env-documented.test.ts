/**
 * An environment variable is written down when the people who configure the
 * project can read of it: in an env example, in a document, in a
 * deployment's configuration. Found on a project of 10,494 Python files that
 * documents its configuration in its documentation and keeps one example for
 * its container: every read of every variable was reported against that one
 * file (1,129 places in 272 files, 113 hours of work claimed). A real
 * repository on disk, analyzed whole.
 */

import { afterAll, describe, expect, it } from 'vitest';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { analyzeProject } from '../index.js';

const roots: string[] = [];
afterAll(async () => { await Promise.all(roots.map((root) => rm(root, { recursive: true, force: true }))); });

async function repository(files: Record<string, string>): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), 'recurrsive-env-'));
  roots.push(root);
  for (const [path, content] of Object.entries(files)) {
    await mkdir(dirname(join(root, path)), { recursive: true });
    await writeFile(join(root, path), content);
  }
  return root;
}

describe('environment variables and where they are written down', () => {
  it('reads documents and deployment files for the names the code reads, and reports each unnamed variable once', async () => {
    const run = await analyzeProject(await repository({
      'package.json': JSON.stringify({ name: 'service', version: '1.0.0', private: true, scripts: { start: 'node src/server.js' } }),
      'src/server.ts': [
        'export const mail = process.env.SMTP_URL;',
        'export const queue = process.env.QUEUE_URL;',
        'export const salt = process.env.SECRET_SALT;',
        'export const a = process.env.A_KEY;',
        'export const b = process.env.B_KEY;',
      ].join('\n'),
      // read again elsewhere: the same variable, not another entry
      'src/worker.ts': 'export const again = [process.env.A_KEY, process.env.SECRET_SALT, process.env.SMTP_URL];\n',
      'docs/configuration.md': '# Configuration\n\n| Variable | What it does |\n| --- | --- |\n| `SMTP_URL` | where mail is sent |\n',
      'deploy/compose.yaml': 'services:\n  app:\n    environment:\n      QUEUE_URL: amqp://queue\n',
      // what CI sets for itself tells nobody how to configure a deployment
      '.github/workflows/ci.yml': 'on: push\njobs:\n  test:\n    runs-on: ubuntu-latest\n    env:\n      SECRET_SALT: for-tests\n    steps:\n      - run: npm test\n',
    }), { gitHistory: false });

    const references = run.facts.docs.filter((d) => d.kind === 'env_reference').map((d) => [d.path, d.keys]);
    expect(references).toEqual([['deploy/compose.yaml', ['QUEUE_URL']], ['docs/configuration.md', ['SMTP_URL']]]);

    const found = run.findings.filter((f) => f.metadata?.['rule_id'] === 'docs.undocumented-env-vars');
    expect(found).toHaveLength(1);
    expect(found[0]!.description.split('\n')[0]).toBe('3 environment variables read are written down nowhere (no .env example, no document that names them): A_KEY, B_KEY, SECRET_SALT.');
    expect(found[0]!.locations.map((l) => `${l.file}:${l.start_line}`)).toEqual(['src/server.ts:4', 'src/server.ts:5', 'src/server.ts:3']);
  });

  /** What is said of the variables nobody wrote down, one line per package. */
  const said = async (files: Record<string, string>): Promise<string[]> => (await analyzeProject(await repository(files), { gitHistory: false })).findings
    .filter((f) => f.metadata?.['rule_id'] === 'docs.undocumented-env-vars').map((f) => f.description.split('\n')[0]!).sort();

  it('reads what an example says in its comments, not its settings alone', async () => {
    const files = { 'go.mod': 'module example.com/server\n\ngo 1.24\n', 'config/file.go': 'package config\n\nimport "os"\n\nvar file, port, region = os.Getenv("SERVER_CONFIG_FILE"), os.Getenv("SERVER_PORT"), os.Getenv("SERVER_REGION")\n' };
    expect(await said({ ...files, 'server.env.example': '# If $SERVER_CONFIG_FILE is set, that file alone is loaded.\n# SERVER_PORT=80\n' })).toEqual(['1 variable read in code is in no document and not in server.env.example: SERVER_REGION.']);
    expect(await said({ ...files, 'server.env.example': 'SERVER_PORT=80 # `SERVER_REGION` picks another\n# SERVER_CONFIG_FILE: a file to load instead\n' })).toEqual([]);
    // Mentioned while another is explained, a variable is explained nowhere: judged so by hand on a public project before this was built
    expect(await said({ ...files, 'server.env.example': '# The port. A file in SERVER_CONFIG_FILE may say another, by SERVER_REGION\nSERVER_PORT=80\n' })).toEqual(['2 variables read in code are in no document and not in server.env.example: SERVER_CONFIG_FILE, SERVER_REGION.']);
  });

  it('reads the example of any configuration, whatever it is written in', async () => {
    const files = { 'package.json': '{ "name": "service", "private": true }', 'src/a.ts': 'export const all = [process.env.A_KEY, process.env.B_KEY, process.env.C_KEY, process.env.D_KEY];\n' };
    expect(await said(files)).toEqual(['4 environment variables read are written down nowhere (no .env example, no document that names them): A_KEY, B_KEY, C_KEY, D_KEY.']);
    expect(await said({ ...files, 'settings.ini.sample': '; from the environment: A_KEY, B_KEY\n[server]\nkey = ${C_KEY}\n' })).toEqual([]);
    // An example in code is code, and a test's data tells nobody anything
    expect(await said({ ...files, 'src/env.example.ts': 'export const NAMES = "A_KEY B_KEY C_KEY D_KEY";\n', 'tests/fixtures/app.sample.ini': 'A_KEY B_KEY C_KEY D_KEY\n' })).toHaveLength(1);
  });

  it('holds what an example\'s comments name to its package, as it does its settings', async () => {
    const part = (name: string): Record<string, string> => ({ [`packages/${name}/package.json`]: JSON.stringify({ name, version: '1.0.0' }), [`packages/${name}/src/a.ts`]: 'export const key = process.env.SHARED_KEY;\n' });
    const files = { 'package.json': '{ "name": "root", "private": true, "workspaces": ["packages/*"] }', ...part('one'), ...part('two'), 'packages/one/.env.example': '# SHARED_KEY is read from the vault\nPORT=1\n', 'packages/two/.env.example': 'PORT=1\n' };
    expect(await said(files)).toEqual(['1 variable read in packages/two is in no document and not in packages/two/.env.example: SHARED_KEY.']);
  });
});
