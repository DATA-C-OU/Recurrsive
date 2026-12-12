/**
 * A variable the repository sets itself is not configuration a deployment
 * owes. Found on a repository the rules had never run on: five reads of a
 * name its own Next.js configuration defines in its `env` block were each
 * reported as an undocumented environment variable.
 */

import { describe, it, expect } from 'vitest';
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

  it('does not take an env property anywhere else for one', () => {
    expect(env('src/run.ts', "spawn('node', [], { env: { CHILD_ONLY: '1' } });")).toEqual([]);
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
