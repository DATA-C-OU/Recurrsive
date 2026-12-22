/**
 * A rule about routes finds none in a project that answers its requests
 * through a framework whose routes Recurrsive does not read, which is not a
 * clean result: the rule is said not to have run, with the framework named.
 * Django was detected and listed, and three rules about its routes "ran"
 * and found nothing. Real repositories on disk, analyzed whole.
 */

import { afterAll, describe, expect, it } from 'vitest';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { frameworksWithRoutesRead, WEB_FRAMEWORKS } from '@recurrsive/core';
import { analyzeProject, describeCoverage } from '../index.js';
import type { AnalysisRun } from '../index.js';

const roots: string[] = [];
afterAll(async () => { await Promise.all(roots.map((root) => rm(root, { recursive: true, force: true }))); });

async function analyzed(files: Record<string, string>): Promise<AnalysisRun> {
  const root = await mkdtemp(join(tmpdir(), 'recurrsive-routes-'));
  roots.push(root);
  for (const [path, content] of Object.entries(files)) {
    await mkdir(dirname(join(root, path)), { recursive: true });
    await writeFile(join(root, path), content);
  }
  return analyzeProject(root, { gitHistory: false });
}

const DJANGO = {
  'requirements.txt': 'django==5.1\n',
  'manage.py': "import os\nimport sys\n\nif __name__ == '__main__':\n    os.environ.setdefault('DJANGO_SETTINGS_MODULE', 'shop.settings')\n    from django.core.management import execute_from_command_line\n    execute_from_command_line(sys.argv)\n",
  'shop/urls.py': "from django.urls import path\n\nfrom . import views\n\nurlpatterns = [\n    path('orders/', views.create_order),\n    path('orders/', views.create_order),\n]\n",
  'shop/views.py': "import json\n\nfrom django.http import JsonResponse\n\n\ndef create_order(request):\n    order = json.loads(request.body)\n    return JsonResponse(order)\n",
};
const FASTAPI = {
  'api/main.py': "from fastapi import FastAPI\n\napp = FastAPI()\n\n\n@app.get('/health')\ndef health():\n    return {'ok': True}\n",
};
const ABOUT_ROUTES = ['api.duplicate-route', 'api.mutating-endpoint-without-validation', 'api.spec-drift'];
const forRoutes = <T extends { needId: string }>(entries: readonly T[]): T[] => entries.filter((entry) => entry.needId === 'code.routes');

describe('a project that answers requests with a framework whose routes are not read', () => {
  it('is told the rules about routes did not run, and why, where it was told they found nothing', async () => {
    const run = await analyzed(DJANGO);
    expect(run.facts.frameworks).toContain('django');
    expect(run.facts.endpoints).toEqual([]);
    const reason = 'the project answers requests with Django, whose routes Recurrsive does not read (it reads those of Express, Fastify, Hono, Koa, Next.js, NestJS, Flask and FastAPI)';
    expect(forRoutes(run.coverage.evidenceSkipped)).toEqual(ABOUT_ROUTES.map((ruleId) => ({ ruleId, needId: 'code.routes', state: 'unavailable', reason })));
    expect(run.coverage.complete).toBe(false);
    expect(describeCoverage(run.coverage)).toContain(reason);
    // the code itself was read: what does not depend on routes is still judged
    expect(run.coverage.code).toMatchObject({ files: 3, read: 3, unread: {} });
  });

  it('says of a project with routes that were read and a framework whose routes were not, that the rules saw part', async () => {
    const run = await analyzed({ ...DJANGO, ...FASTAPI, 'requirements.txt': 'django==5.1\nfastapi==0.115.0\n' });
    expect(run.facts.endpoints.map((e) => `${e.method} ${e.path}`)).toEqual(['GET /health']);
    expect(forRoutes(run.coverage.evidenceSkipped)).toEqual([]);
    expect(forRoutes(run.coverage.evidencePartial)).toEqual(ABOUT_ROUTES.map((ruleId) => ({ ruleId, needId: 'code.routes', reason: 'the routes registered with Django were not read' })));
  });

  it('says nothing of the kind where the routes are read, or where nothing answers requests', async () => {
    const served = await analyzed({ ...FASTAPI, 'requirements.txt': 'fastapi==0.115.0\n' });
    expect([...forRoutes(served.coverage.evidenceSkipped), ...forRoutes(served.coverage.evidencePartial)]).toEqual([]);
    const library = await analyzed({ 'pyproject.toml': '[project]\nname = "sums"\nversion = "1.0.0"\n', 'sums/__init__.py': 'def add(a, b):\n    return a + b\n' });
    expect([...forRoutes(library.coverage.evidenceSkipped), ...forRoutes(library.coverage.evidencePartial)]).toEqual([]);
  });
});

describe('the table of web frameworks', () => {
  it('names each once, and says in one sentence whose routes are read', () => {
    expect(new Set(WEB_FRAMEWORKS.map((f) => f.id)).size).toBe(WEB_FRAMEWORKS.length);
    expect(frameworksWithRoutesRead()).toBe('Express, Fastify, Hono, Koa, Next.js, NestJS, Flask and FastAPI');
  });
});
