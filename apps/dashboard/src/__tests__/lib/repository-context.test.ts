import { describe, expect, it } from 'vitest';
import { repositoryContext } from '@/lib/repository-context';

describe('repositoryContext', () => {
  it.each([
    ['https://github.com/DATA-C-OU/Recurrsive.git', 'github.com/DATA-C-OU/Recurrsive', 'main'],
    ['https://github.com/DATA-C-OU/Recurrsive.git?token=secret#readme', 'github.com/DATA-C-OU/Recurrsive', 'release'],
    ['https://user:password@git.example.com/team/service.git?access_token=secret', 'git.example.com/team/service', 'Default branch'],
    ['ssh://git@github.com/org/repo.git', 'github.com/org/repo', 'Default branch'],
    ['git@github.com:org/repo.git', 'github.com/org/repo', 'Default branch'],
    ['git://code.example.net/group/repo.git', 'code.example.net/group/repo', 'Default branch'],
  ])('formats remote repository %s without exposing URL secrets', (repository, label, branchLabel) => {
    const result = repositoryContext(repository, branchLabel === 'Default branch' ? null : branchLabel);
    expect(result).toEqual({ label, branchLabel, kind: 'remote' });
    expect(result.label).not.toMatch(/secret|password|token/i);
  });

  it.each([
    ['/srv/recurrsive/projects/demo', 'Local repository / demo'],
    ['./projects/demo', 'Local repository / demo'],
    ['C:\\work\\projects\\demo', 'Local repository / demo'],
    ['/srv/recurrsive/projects/demo.git/', 'Local repository / demo'],
  ])('keeps local repository paths private for %s', (repository, label) => {
    expect(repositoryContext(repository, 'main')).toEqual({
      label,
      branchLabel: null,
      kind: 'local',
    });
    expect(repositoryContext(repository, 'main').label).not.toContain('/srv/');
  });

  it('does not invent branch information when it is absent', () => {
    expect(repositoryContext('https://github.com/org/repo')).toEqual({
      label: 'github.com/org/repo',
      branchLabel: null,
      kind: 'remote',
    });
  });

  it.each(['', '   ', '::::', 'javascript:alert(1)', 'https://'])(
    'handles invalid repository references safely: %s',
    (repository) => {
      expect(repositoryContext(repository)).toEqual({
        label: repository.trim() ? 'Repository reference unavailable' : 'Repository unavailable',
        branchLabel: null,
        kind: 'unknown',
      });
    },
  );

  it('removes control characters from branch labels', () => {
    expect(repositoryContext('https://github.com/org/repo', 'feature\nunsafe').branchLabel)
      .toBe('featureunsafe');
  });
});
