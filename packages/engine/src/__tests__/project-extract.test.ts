/**
 * Manifests: every declared dependency is read (a requirement with extras
 * does not end the list), and each is located on the line that declares it,
 * so a finding about a dependency points at it and not at line 1.
 */

import { describe, it, expect } from 'vitest';
import { declarationLines, extractPackages, packageJsonDependencyLines } from '../extract/project.js';
import type { InventoryEntry } from '../inventory.js';

const entry = (path: string, content: string): InventoryEntry => ({ path, content, role: 'config', language: 'other', bytes: content.length, lines: content.split('\n').length } as InventoryEntry);

const PACKAGE_JSON = `{
  "name": "web",
  "private": true,
  "scripts": {
    "eslint": "eslint .",
    "build": "next build"
  },
  "dependencies": {
    "next": "^15.0.0",
    "@scope/pkg": "^1.2.3",
    "zod": "^3.23.0"
  },
  "devDependencies": {
    "eslint": "^9.0.0",
    "zod": "^3.22.0"
  },
  "peerDependencies": {
    "react": ">=18"
  }
}
`;

describe('package.json', () => {
  it('locates each dependency on the line that declares it, never on a script of the same name', () => {
    expect(packageJsonDependencyLines(PACKAGE_JSON)).toEqual({ next: 9, '@scope/pkg': 10, zod: 11, eslint: 14, react: 18 });
    const [pkg] = extractPackages([entry('web/package.json', PACKAGE_JSON)]);
    expect(pkg!.dependencyLines).toEqual({ next: 9, '@scope/pkg': 10, zod: 11, eslint: 14, react: 18 });
    expect(pkg!.dependencies).toEqual({ next: '^15.0.0', '@scope/pkg': '^1.2.3', zod: '^3.23.0' });
  });

  it('gives no line for a manifest written on one line', () => {
    const [pkg] = extractPackages([entry('package.json', '{"name":"x","dependencies":{"zod":"^3.23.0"}}')]);
    expect(pkg!.dependencies).toEqual({ zod: '^3.23.0' });
    expect(pkg!.dependencyLines).toEqual({});
  });
});

describe('Python manifests and go.mod', () => {
  const PYPROJECT = `[project]
name = "svc"
version = "1.0.0"
dependencies = [
  "fastapi>=0.110",
  "uvicorn[standard]>=0.20",
  "langfuse>=2.0",
  'httpx[http2,brotli]',
]

[tool.poetry.group.dev.dependencies]
pytest = "^8.0"
`;

  it('reads every requirement of a PEP 621 list: extras in brackets do not end it', () => {
    const [pkg] = extractPackages([entry('pyproject.toml', PYPROJECT)]);
    expect(pkg!.dependencies).toEqual({ fastapi: '>=0.110', uvicorn: '>=0.20', langfuse: '>=2.0', httpx: '*' });
    expect(pkg!.devDependencies).toEqual({ pytest: '^8.0' });
    expect(pkg!.dependencyLines).toEqual({ fastapi: 5, uvicorn: 6, langfuse: 7, httpx: 8, pytest: 12 });
  });

  it('locates requirements.txt and go.mod declarations', () => {
    const [req] = extractPackages([entry('requirements.txt', '# pinned\nFlask==3.0.0\nrequests[socks]>=2.31\n-r other.txt\n')]);
    expect(req!.dependencies).toEqual({ flask: '==3.0.0', requests: '>=2.31' });
    expect(req!.dependencyLines).toEqual({ flask: 2, requests: 3 });
    const [mod] = extractPackages([entry('go.mod', 'module example.com/svc\n\ngo 1.22\n\nrequire (\n\tgithub.com/gin-gonic/gin v1.9.1\n\tgolang.org/x/sync v0.6.0\n)\n')]);
    expect(mod!.dependencyLines).toEqual({ 'github.com/gin-gonic/gin': 6, 'golang.org/x/sync': 7 });
  });

  it('matches a name as a whole, not as the start of another', () => {
    expect(declarationLines('requests-toolbelt==1.0\nrequests==2.31\n', ['requests'])).toEqual({ requests: 2 });
    expect(declarationLines('nothing here\n', ['requests'])).toEqual({});
  });
});
