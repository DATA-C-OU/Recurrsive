/**
 * A file may give, under a name, something of what it has under that very
 * name: `module.exports = { home: home.home }`. Found on LibreChat, whose
 * whole analysis failed on it ("Maximum call stack size exceeded"): the name
 * was followed to `home.home`, `home.home.home` and on. A real project on
 * disk, analyzed whole.
 */

import { afterAll, describe, expect, it } from 'vitest';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { analyzeProject } from '../index.js';

const roots: string[] = [];
afterAll(async () => { await Promise.all(roots.map((root) => rm(root, { recursive: true, force: true }))); });

async function routesOf(files: Record<string, string>): Promise<string[]> {
  const root = await mkdtemp(join(tmpdir(), 'recurrsive-names-'));
  roots.push(root);
  for (const [path, content] of Object.entries({ 'package.json': '{ "name": "service", "private": true, "dependencies": { "express": "^5.0.0" } }', ...files })) {
    await mkdir(dirname(join(root, path)), { recursive: true });
    await writeFile(join(root, path), content);
  }
  const { facts } = await analyzeProject(root, { gitHistory: false });
  return facts.endpoints.map((e) => `${e.method} ${e.path}`).sort();
}

const APP = "const express = require('express');\nconst { home, away } = require('./handlers');\nconst app = express();\napp.use('/home', home);\napp.use('/away', away);\napp.listen(3000);\n";

describe('a name that is something of itself', () => {
  it('is followed once, and what the project declares is read', async () => {
    expect(await routesOf({
      'src/app.js': APP,
      'src/handlers.js': "const express = require('express');\nconst home = makeHome();\nconst away = express.Router();\naway.get('/list', (req, res) => res.json([]));\nmodule.exports = { home: home.home, away };\n",
    })).toEqual(['GET /away/list']);
  });

  it('as are two that are something of each other', async () => {
    expect(await routesOf({
      'src/app.js': `${APP}app.get('/up', (req, res) => res.end());\n`,
      'src/handlers.js': 'const home = makeHome();\nconst away = makeAway();\nmodule.exports = { home: away.home, away: home.away };\n',
    })).toEqual(['GET /up']);
  });
});
