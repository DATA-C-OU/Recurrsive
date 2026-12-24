/**
 * A variable the repository sets itself is not configuration a deployment
 * owes. Found on a repository the rules had never run on: five reads of a
 * name its own Next.js configuration defines in its `env` block were each
 * reported as an undocumented environment variable.
 */

import { describe, it, expect } from 'vitest';
import { isEnvExample } from '../extract/project.js';
import { extractPython } from '../extract/python.js';
import { extractTypeScript } from '../extract/typescript.js';

const env = (path: string, source: string) => extractTypeScript(path, source).envVars.map((e) => `${e.sets ? 'sets' : 'reads'} ${e.name}`).sort();

describe('where a repository sets an environment variable itself', () => {
  it('reads the env block of a Next.js configuration, whatever shape the configuration is written in', () => {
    expect(env('next.config.ts', [
      "const base = process.env.IS_DEMO === '1' ? '/demo' : '';",
      'const config = { basePath: base, env: { NEXT_PUBLIC_BASE_PATH: base, "NEXT_PUBLIC_FLAG": "1" } };',
      'export default config;',
    ].join('\n'))).toEqual(['reads IS_DEMO', 'sets NEXT_PUBLIC_BASE_PATH', 'sets NEXT_PUBLIC_FLAG']);
    expect(env('apps/web/next.config.mjs', 'export default withPlugin({ env: { BUILD_ID: id } });')).toEqual(['sets BUILD_ID']);
  });

  it('reads what a program gives a process it starts, and not what it only passes on', () => {
    expect(env('src/run.ts', "spawn('node', [], { env: { CHILD_ONLY: '1', path: '/x', TOKEN: process.env.TOKEN } });")).toEqual(['reads TOKEN', 'sets CHILD_ONLY']);
    expect(env('src/run.ts', "const childEnv = { ...process.env, MARKED: 'yes' };\nchildEnv.ALSO = '1';\nchildEnv['TOO'] = '2';\nstate.NOT_ONE = 3;")).toEqual(['sets ALSO', 'sets MARKED', 'sets TOO']);
  });

  it('reads the same in Python, where giving a variable a value is no read of it', () => {
    const python = (code: string): string[] => extractPython('app/run.py', code).envVars.map((e) => `${e.sets ? 'sets' : 'reads'} ${e.name}`).sort();
    expect(python("import os\nos.environ['MARKED'] = '1'\nos.environ.setdefault('MODE', 'web')\ntoken = os.environ['TOKEN']\n")).toEqual(['reads TOKEN', 'sets MARKED', 'sets MODE']);
    expect(python("import os, subprocess\nenv = os.environ.copy()\nenv['CHILD'] = '1'\nsubprocess.run(cmd, env={**os.environ, 'OWN': '1', 'KEY': os.environ['KEY']})\nsubprocess.run(cmd, env=dict(os.environ, BESIDE='1'))\nrow['NOT_ONE'] = 1\n"))
      .toEqual(['reads KEY', 'sets BESIDE', 'sets CHILD', 'sets OWN']);
  });

  it('takes a value written back to what was read for one passed on, which whoever runs it still provides', () => {
    expect(env('src/db.ts', "const url = process.env.DATABASE_URL;\nprocess.env.DATABASE_URL = pooled(url);\nprocess.env.MODE = 'web';\nif (process.env.MODE) start();")).toEqual(['reads DATABASE_URL', 'reads MODE', 'sets MODE']);
    const python = extractPython('app/db.py', "import os\nurl = os.getenv('DATABASE_URL')\nos.environ['DATABASE_URL'] = pooled(url)\nos.environ['FROM_ARGS'] = args.token\n").envVars;
    expect(python.map((e) => `${e.sets ? 'sets' : 'reads'} ${e.name}`)).toEqual(['reads DATABASE_URL', 'sets FROM_ARGS']);
  });

  it('knows an example of an environment by its name, whatever stands before or between', () => {
    for (const name of ['.env.example', 'env.sample', '.env.local.example', 'server.env.example', 'example.env', '.example.env', 'template-env', '.env.dist', '.env.defaults']) expect(isEnvExample(name), name).toBe(true);
    for (const name of ['.env', '.env.production', 'env.example.ts', 'environment-template.json', 'example.md', 'envelope-template-1.png', 'example.env.yaml']) expect(isEnvExample(name), name).toBe(false);
  });

  it('reads a bundler\'s define map, in a configuration and handed to DefinePlugin', () => {
    expect(env('vite.config.ts', "export default { define: { 'process.env.APP_VERSION': JSON.stringify(v), 'import.meta.env.BUILT_AT': now, __DEV__: true } };"))
      .toEqual(['sets APP_VERSION', 'sets BUILT_AT']);
    expect(env('webpack.config.js', "module.exports = { plugins: [new webpack.DefinePlugin({ 'process.env.API_URL': JSON.stringify(url) })] };")).toEqual(['sets API_URL']);
  });

  it('reads an assignment as setting, and a read beside it as a read', () => {
    expect(env('src/boot.ts', "process.env.TZ_NAME = 'UTC';\nprocess.env['NODE_OPTIONS_EXTRA'] = '';\nexport const tz = process.env.TZ_NAME ?? process.env.OTHER;"))
      .toEqual(['reads OTHER', 'reads TZ_NAME', 'sets NODE_OPTIONS_EXTRA', 'sets TZ_NAME']);
  });
});
