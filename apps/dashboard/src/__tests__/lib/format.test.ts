import { describe, it, expect } from 'vitest';
import { describeClient, engineTime, formatHours, repositoryName } from '@/lib/format';
import { PRODUCT } from '@/lib/product';

describe('engineTime', () => {
  it('is a run without what the model took of it, so runs that asked it and runs that did not compare', () => {
    expect(engineTime({ durationMs: 287_000, explanations: { requested: true, duration_ms: 245_000 } })).toBe(42_000);
    expect(engineTime({ durationMs: 40_000, explanations: { requested: false } })).toBe(40_000);
    expect(engineTime({ durationMs: 40_000 })).toBe(40_000);
  });

  it('is not known for a run that asked the model before its time was recorded', () => {
    expect(engineTime({ durationMs: 287_000, explanations: { requested: true } })).toBeNull();
  });
});

describe('formatHours', () => {
  it('writes hours as every surface does (`hoursSaid`), and a dash for none', () => {
    expect([0.6, 1, 13, 350, 2800, 28_000].map(formatHours)).toEqual(['0.6 h', '1 h', '13 h', '350 h', '2,800 h', '28,000 h']);
    expect(formatHours(null)).toBe('—');
  });
});

describe('repositoryName', () => {
  it('is the host and the path, however the repository is fetched, and a directory as it is', () => {
    for (const address of ['https://github.com/org/app.git', 'https://github.com/org/app', 'https://github.com/org/app/', 'ssh://git@github.com/org/app.git', 'git@github.com:org/app.git']) expect(repositoryName(address), address).toBe('github.com/org/app');
    expect(repositoryName('https://git.example.com:8443/team/a.gitlab/')).toBe('git.example.com:8443/team/a.gitlab');
    expect(repositoryName('/srv/app')).toBe('/srv/app');
    expect(repositoryName('/')).toBe('/');
  });
});

describe('describeClient', () => {
  it.each([
    ['Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/142.0.0.0 Safari/537.36', 'Chrome 142 on macOS'],
    ['Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/142.0.0.0 Safari/537.36 Edg/142.0.0.0', 'Edge 142 on Windows'],
    ['Mozilla/5.0 (X11; Linux x86_64; rv:140.0) Gecko/20100101 Firefox/140.0', 'Firefox 140 on Linux'],
    ['Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1', 'Safari 18 on iOS'],
    ['Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/158.0.8127.36 Safari/537.36', 'Headless Chrome 158 on Linux'],
    ['curl/8.5.0', 'curl 8.5.0'],
    [`${PRODUCT.id}-cli/0.5.7`, `${PRODUCT.name} CLI 0.5.7`],
    ['something-else/1.0', 'something-else/1.0'],
  ])('%s → %s', (ua, expected) => {
    expect(describeClient(ua)).toBe(expected);
  });

  it('says when there is no user agent', () => {
    expect(describeClient(null)).toBe('Unknown client');
  });
});
