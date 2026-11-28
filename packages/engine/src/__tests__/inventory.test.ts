import { describe, it, expect } from 'vitest';
import { roleOf } from '../inventory.js';

describe('file roles', () => {
  it.each([
    ['src/server.ts', 'typescript', 'source'],
    ['lib/router/index.js', 'javascript', 'source'],
    ['examples/online/index.js', 'javascript', 'example'],
    ['packages/web/example/app.tsx', 'typescript', 'example'],
    ['samples/basic.py', 'python', 'example'],
    ['demos/chat/Dockerfile', 'dockerfile', 'example'],
    ['examples/fixtures/data.ts', 'typescript', 'fixture'],
    ['test/app.router.js', 'javascript', 'test'],
    ['src/__tests__/x.test.ts', 'typescript', 'test'],
    ['scripts/release.ts', 'typescript', 'script'],
    ['vendor/lib.js', 'javascript', 'vendored'],
    ['types/index.d.ts', 'typescript', 'generated'],
    ['docs/guide.md', 'markdown', 'docs'],
    ['Dockerfile', 'dockerfile', 'build'],
  ] as const)('%s → %s', (path, language, role) => {
    expect(roleOf(path, language)).toBe(role);
  });

  it('does not treat names that merely contain "example" as examples', () => {
    expect(roleOf('src/exampleService.ts', 'typescript')).toBe('source');
    expect(roleOf('src/examples-api/handler.ts', 'typescript')).toBe('source');
  });
});
