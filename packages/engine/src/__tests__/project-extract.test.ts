/**
 * Manifests: every declared dependency is read (a requirement with extras
 * does not end the list), and each is located on the line that declares it,
 * so a finding about a dependency points at it and not at line 1.
 */

import { describe, it, expect } from 'vitest';
import { declarationLines, extractDocs, extractPackages, packageJsonDependencyLines, pointsToSecurityPolicy } from '../extract/project.js';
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

describe('a security policy kept elsewhere', () => {
  it('counts a root README that links to the policy or says how to report', () => {
    expect(pointsToSecurityPolicy('# app\n\nSee our [Security Policy](https://github.com/acme/app/security/policy).\n')).toBe(true);
    expect(pointsToSecurityPolicy('# app\n\n## Security\n\nPlease report vulnerabilities to security@acme.dev, not as issues.\n\n## License\nMIT\n')).toBe(true);
    expect(pointsToSecurityPolicy('# app\n\n## Security\n\nThis library escapes all output.\n\n## Report a bug\nhttps://github.com/acme/app/issues\n')).toBe(false);
    expect(pointsToSecurityPolicy('# app\n\nA fast router.\n')).toBe(false);
  });

  it('records it as the repository\'s security document', () => {
    const docs = extractDocs([entry('README.md', 'Report security issues: see https://github.com/acme/app/security/policy\n'), entry('docs/README.md', 'See SECURITY.md\n')]);
    expect(docs.filter((d) => d.kind === 'security').map((d) => d.path)).toEqual(['README.md']);
  });
});

describe('peer dependencies from the lockfile', () => {
  it('reads every installed package\'s peers from package-lock.json and pnpm-lock.yaml', () => {
    const manifest = entry('package.json', JSON.stringify({ name: 'app', dependencies: { langchain: '^0.1.0', 'd3-dsv': '^2.0.0', 'pdf-parse': '1.1.1', '@scope/ui': '1.0.0', react: '^18.0.0' } }));
    const peersFrom = (lockfile: string, content: string) => extractPackages([manifest, entry(lockfile, content)])[0]!.requiredAsPeerBy;
    expect(peersFrom('package-lock.json', JSON.stringify({
      lockfileVersion: 3,
      packages: {
        '': { dependencies: { langchain: '^0.1.0' } },
        'node_modules/langchain': { version: '0.1.0', peerDependencies: { 'd3-dsv': '^2.0.0', 'pdf-parse': '1.1.1' }, peerDependenciesMeta: { 'd3-dsv': { optional: true } } },
        'apps/web/node_modules/@scope/ui': { version: '1.0.0', peerDependencies: { react: '>=18' } },
      },
    }))).toEqual({ 'd3-dsv': ['langchain'], 'pdf-parse': ['langchain'], react: ['@scope/ui'] });
    expect(peersFrom('pnpm-lock.yaml', [
      "lockfileVersion: '9.0'",
      'packages:',
      '  langchain@0.1.0:',
      '    resolution: {integrity: sha512-x}',
      '    peerDependencies:',
      "      d3-dsv: ^2.0.0",
      "  '@scope/ui@1.0.0':",
      '    peerDependencies:',
      "      react: '>=18'",
    ].join('\n'))).toEqual({ 'd3-dsv': ['langchain'], react: ['@scope/ui'] });
    // A yarn lockfile does not record peers, and a lockfile that cannot be read says nothing
    expect(peersFrom('yarn.lock', 'langchain@^0.1.0:\n  version "0.1.0"\n')).toBeUndefined();
    expect(peersFrom('package-lock.json', '{ not json')).toBeUndefined();
  });

  it('records the peer range each installed package accepts for a declared dependency', () => {
    const [pkg] = extractPackages([
      entry('package.json', JSON.stringify({ name: 'web', devDependencies: { eslint: '^9', 'eslint-config-next': '16.4.6' } })),
      entry('pnpm-lock.yaml', [
        "lockfileVersion: '9.0'",
        'packages:',
        '  eslint-plugin-react@7.37.5:',
        '    peerDependencies:',
        "      eslint: ^3 || ^9.7",
        '  /eslint-plugin-import@2.32.0(eslint@9.39.4):',
        '    peerDependencies:',
        "      eslint: ^9",
        '  left-pad@1.3.0:',
        '    resolution: {integrity: sha512-x}',
      ].join('\n')),
    ]);
    expect(pkg!.peerConstraints).toEqual({ eslint: [{ by: 'eslint-plugin-import@2.32.0', range: '^9' }, { by: 'eslint-plugin-react@7.37.5', range: '^3 || ^9.7' }] });
  });

  it('says which declared dependency another one needs as a peer', () => {
    const [pkg] = extractPackages([
      entry('package.json', JSON.stringify({ name: 'app', dependencies: { langchain: '^0.1.0', 'd3-dsv': '^2.0.0', zod: '^3.0.0' } })),
      entry('package-lock.json', JSON.stringify({ packages: { 'node_modules/langchain': { peerDependencies: { 'd3-dsv': '^2.0.0', openai: '*' } } } })),
    ]);
    expect(pkg!.requiredAsPeerBy).toEqual({ 'd3-dsv': ['langchain'] });
  });
});
