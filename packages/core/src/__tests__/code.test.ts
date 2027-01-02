/**
 * The code a result points at: how a place is named, what is shown and kept
 * of it, and where it is on the repository's host.
 */

import { describe, expect, it } from 'vitest';
import {
  codeAt, type CodePlace, commitUrl, excerptOf, gitHubSlug, hostedRepository, inCode, inlinePieces, keepCode, KeptCodeSchema, placeCount, placeName, placeNames, placeShown, placesShownWith, placesWithCode, pointsAt, renderExcerpt, sourceUrl, stepAt, wayShown, whyNoCode, withoutLineNumbers,
} from '../index.js';

/** A file of `n` lines, each saying its number. */
const file = (n: number): string[] => Array.from({ length: n }, (_, i) => `line ${i + 1}`);
const FILES: Record<string, string[]> = { 'a.ts': file(20), 'long.ts': file(500), 'b.ts': file(5) };
const linesOf = async (name: string): Promise<string[] | null> => FILES[name] ?? null;
const numbers = (e: ReturnType<typeof codeAt>): number[] => e?.lines.map((l) => l.n) ?? [];

describe('the name of a place', () => {
  it('is its file, its line, or its lines', () => {
    expect(placeName({ file: 'a.ts' })).toBe('a.ts');
    expect(placeName({ file: 'a.ts', start_line: null, end_line: null })).toBe('a.ts');
    expect(placeName({ file: 'a.ts', start_line: 12 })).toBe('a.ts:12');
    expect(placeName({ file: 'a.ts', start_line: 12, end_line: 12 })).toBe('a.ts:12');
    expect(placeName({ file: 'a.ts', start_line: 12, end_line: 14 })).toBe('a.ts:12–14');
  });
});

describe('the code kept with an analysis', () => {
  it('gives each place its lines with those around it, and is what its schema says', async () => {
    const kept = await keepCode([{ file: 'a.ts', start_line: 10 }, { file: 'a.ts', start_line: 1, end_line: 2 }], linesOf);
    expect(numbers(codeAt(kept, { file: 'a.ts', start_line: 10 }))).toEqual([7, 8, 9, 10, 11, 12, 13]);
    expect(numbers(codeAt(kept, { file: 'a.ts', start_line: 1, end_line: 2 }))).toEqual([1, 2, 3, 4, 5]);
    expect(codeAt(kept, { file: 'a.ts', start_line: 10 })).toEqual(excerptOf(FILES['a.ts']!, 10));
    expect(KeptCodeSchema.parse(JSON.parse(JSON.stringify(kept)))).toEqual(kept);
  });

  it('keeps a line once however many places share it', async () => {
    const kept = await keepCode([{ file: 'a.ts', start_line: 10 }, { file: 'a.ts', start_line: 11 }, { file: 'a.ts', start_line: 10 }], linesOf);
    expect(kept.files['a.ts']).toEqual({ lines: 20, kept: [{ from: 7, text: ['line 7', 'line 8', 'line 9', 'line 10', 'line 11', 'line 12', 'line 13', 'line 14'] }] });
  });

  it('keeps a long construct by its beginning and its end, and says which lines are left out', async () => {
    const place = { file: 'long.ts', start_line: 100, end_line: 300 };
    const code = codeAt(await keepCode([place], linesOf), place)!;
    expect(code.lines).toHaveLength(29);
    expect([code.lines[0]!.n, code.lines.at(-1)!.n]).toEqual([97, 303]);
    expect(code.gap).toEqual({ from: 119, to: 296 });
    expect(numbers(code)).not.toContain(119);
  });

  it('a place that is the whole of a long file is about the file: its size, not its imports; a short file is shown', async () => {
    const whole = { file: 'long.ts', start_line: 1, end_line: 500 };
    const short = { file: 'b.ts', start_line: 1, end_line: 5 };
    const kept = await keepCode([whole, short], linesOf);
    const [a, b] = placesWithCode([whole, short], { kept });
    expect(a).toEqual({ ...whole, about: { kind: 'file', lines: 500 } });
    expect(placeShown(a!)).toEqual({ name: 'long.ts', note: '500 lines' });
    expect(numbers(b!.code!)).toEqual([1, 2, 3, 4, 5]);
    expect(whyNoCode([a!, b!], kept)).toBeNull();
  });

  it('keeps the first places while there is room, and a shorter one after one that did not fit', async () => {
    const places: CodePlace[] = [{ file: 'a.ts', start_line: 10 }, { file: 'long.ts', start_line: 100, end_line: 300 }, { file: 'b.ts', start_line: 1 }];
    const kept = await keepCode(places, linesOf, 100);
    expect(places.map((p) => codeAt(kept, p) !== null)).toEqual([true, false, true]);
    const shown = placesWithCode(places.map((p) => ({ file: p.file, start_line: p.start_line!, ...(p.end_line ? { end_line: p.end_line } : {}) })), { kept });
    expect(whyNoCode(shown, kept)).toMatch(/^The code of 1 of 3 places was not kept/);
  });

  it('has none for a file it could not read, a line the file has not, or a place without a line', async () => {
    const places: CodePlace[] = [{ file: 'gone.ts', start_line: 3 }, { file: 'a.ts', start_line: 99 }, { file: 'a.ts' }];
    const kept = await keepCode(places, linesOf);
    for (const p of places) expect(codeAt(kept, p)).toBeNull();
    expect(codeAt(kept, { file: 'constructor', start_line: 1 })).toBeNull();
    expect(codeAt(null, places[0]!)).toBeNull();
  });

  it('asks for each file once, and is the same whatever order the files are read in', async () => {
    const asked: string[] = [];
    const places = ['a.ts', 'long.ts', 'b.ts', 'a.ts'].map((name, i) => ({ file: name, start_line: i + 1 }));
    const slow = async (name: string): Promise<string[] | null> => {
      asked.push(name);
      await new Promise((r) => setTimeout(r, name === 'a.ts' ? 15 : 1));
      return linesOf(name);
    };
    expect(await keepCode(places, slow)).toEqual(await keepCode(places, linesOf));
    expect(asked.sort()).toEqual(['a.ts', 'b.ts', 'long.ts']);
  });

  it('shows what a line holds: control characters and those that reorder text are written out, and a cut line says so', async () => {
    const lines = ['\u001b[31mred\u0007', 'if (admin) { \u202e} \u2066// check\u2069', 'a\tb', 'x'.repeat(500)];
    const code = excerptOf(lines, 1)!;
    expect(code.lines.map((l) => l.text)).toEqual(['<U+001B>[31mred<U+0007>', 'if (admin) { <U+202E>} <U+2066>// check<U+2069>', 'a\tb', `${'x'.repeat(199)}…`]);
  });
});

describe('places that stand together', () => {
  const at = (start_line: number, end_line?: number, name = 'a.ts') => ({ file: name, start_line, ...(end_line ? { end_line } : {}), start_column: 5 });
  const shown = async (places: ReturnType<typeof at>[], room?: number) => placesWithCode(places, { kept: await keepCode(places, linesOf, room), repository: 'https://github.com/o/r', commit: 'abc' });

  it('are one place: lines that follow each other one stretch, others each named, with one excerpt and one address', async () => {
    const [three, ...none] = await shown([at(8), at(9), at(10)]);
    expect(none).toEqual([]);
    expect(three).toMatchObject({ start_line: 8, end_line: 10, start_column: 5, places: 3, url: 'https://github.com/o/r/blob/abc/a.ts#L8-L10' });
    expect(three).not.toHaveProperty('marks');
    expect(placeName(three!)).toBe('a.ts:8–10');
    expect(numbers(three!.code!)).toEqual([5, 6, 7, 8, 9, 10, 11, 12, 13]);

    const [apart] = await shown([at(4), at(8, 9), at(12), at(12)]);
    expect(apart).toMatchObject({ start_line: 4, end_line: 12, marks: [{ from: 4, to: 4 }, { from: 8, to: 9 }, { from: 12, to: 12 }], places: 4 });
    expect(placeName(apart!)).toBe('a.ts:4, 8–9, 12');
    expect([3, 4, 5, 8, 9, 10, 12].filter((n) => pointsAt(apart!, n))).toEqual([4, 8, 9, 12]);
    expect(placeCount([apart!, three!, { file: 'b.ts' }])).toBe(8);
  });

  it('are named together where only their names are given', () => {
    const lines = [32, 33, 34, 40, 90].map((start_line) => ({ file: 'a.ts', start_line }));
    expect(placeNames([...lines, { file: 'b.ts' }], 2)).toEqual({ names: ['a.ts:32–34, 40', 'a.ts:90'], more: 1 });
    expect(placeNames([...lines, { file: 'b.ts' }], 1)).toEqual({ names: ['a.ts:32–34, 40'], more: 2 });
  });

  it('stay apart in another file, out of order, where the code between would not be shown, and past what one place shows', async () => {
    expect((await shown([at(3), at(3, undefined, 'b.ts'), at(4)])).map(placeName)).toEqual(['a.ts:3', 'b.ts:3', 'a.ts:4']);
    expect((await shown([at(9), at(8)])).map(placeName)).toEqual(['a.ts:9', 'a.ts:8']);
    expect((await shown([at(3), at(10), at(18)])).map(placeName)).toEqual(['a.ts:3, 10', 'a.ts:18']);
    const long = await shown(Array.from({ length: 12 }, (_, i) => at(100 + i * 5, undefined, 'long.ts')));
    expect(long.map((p) => p.places)).toEqual([5, 5, 2]);
    expect(long.every((p) => p.code!.lines.length <= 30)).toBe(true);
    // Many stretches are named by the first line and the last
    expect(placeName(long[0]!)).toBe('long.ts:100–120');
    // The whole of a long file is about the file, not its first lines
    expect((await shown([at(1, 500, 'long.ts'), at(3, undefined, 'long.ts')])).map((p) => p.about?.kind)).toEqual(['file', undefined]);
  });

  it('are shown one by one when there was room for the lines of some alone', async () => {
    const places = await shown([at(5), at(12)], 60);
    expect(places.map(placeName)).toEqual(['a.ts:5', 'a.ts:12']);
    expect(places.map((p) => p.code !== undefined)).toEqual([true, false]);
  });
});

describe('how a place is reached', () => {
  const way = [stepAt('GET /cats', { file: 'long.ts', line: 200 }), stepAt('find()', { file: 'b.ts', line: 2 })];
  const reached = { file: 'a.ts', start_line: 8, way };

  it('is each step with its line and its address, and one line of words', async () => {
    const kept = await keepCode([reached, ...placesShownWith([reached])], linesOf);
    const [place] = placesWithCode([reached], { kept, repository: 'https://github.com/o/r', commit: 'abc' });
    expect(place!.way).toEqual([
      { says: 'GET /cats', file: 'long.ts', start_line: 200, text: 'line 200', url: 'https://github.com/o/r/blob/abc/long.ts#L200' },
      { says: 'find()', file: 'b.ts', start_line: 2, text: 'line 2', url: 'https://github.com/o/r/blob/abc/b.ts#L2' },
    ]);
    expect(wayShown(way)).toBe('GET /cats (long.ts:200) → find() (b.ts:2)');
  });

  it('shows a line once when two steps are on it', async () => {
    const one = { file: 'a.ts', start_line: 8, way: [stepAt('GET /cats', { file: 'b.ts', line: 2 }), stepAt('find()', { file: 'b.ts', line: 2 }), stepAt('run()', { file: 'b.ts', line: 3 })] };
    const [place] = placesWithCode([one], { kept: await keepCode([one, ...placesShownWith([one])], linesOf) });
    expect(place!.way!.map((step) => step.text)).toEqual(['line 2', undefined, 'line 3']);
  });

  it('is said without the lines that were not kept, and without addresses nobody knows', async () => {
    const [place] = placesWithCode([reached], { kept: await keepCode([reached], linesOf) });
    expect(place!.way).toEqual(way);
  });

  it('a place says how severe it is beside its name, and stands apart from a neighbor that is not', async () => {
    const places = [{ file: 'a.ts', start_line: 8, severity: 'critical' as const }, { file: 'a.ts', start_line: 9, severity: 'high' as const }, { file: 'a.ts', start_line: 10, severity: 'high' as const }];
    const shown = placesWithCode(places, { kept: await keepCode(places, linesOf) });
    expect(shown.map((p) => [placeShown(p).name, placeShown(p).note])).toEqual([['a.ts:8', 'critical'], ['a.ts:9–10', 'high']]);
    expect(placeShown({ file: 'long.ts', about: { kind: 'file', lines: 500 }, severity: 'high' })).toEqual({ name: 'long.ts', note: '500 lines, high' });
    expect(placeShown({ file: 'a.ts', start_line: 8 })).toEqual({ name: 'a.ts:8' });
  });

  it('keeps neighbors apart when they are not reached the same way, and shows as one those that are', async () => {
    const next = { file: 'a.ts', start_line: 9 };
    const kept = await keepCode([reached, next], linesOf);
    expect(placesWithCode([reached, next], { kept }).map(placeName)).toEqual(['a.ts:8', 'a.ts:9']);
    // Two calls a request reaches by the same steps, on one line and the next: one place, its way said once
    const [both, ...others] = placesWithCode([reached, { ...next, way }], { kept });
    expect(others).toEqual([]);
    expect(both).toMatchObject({ start_line: 8, end_line: 9, places: 2, way: [{ says: 'GET /cats' }, { says: 'find()' }] });
  });
});

describe('a place read beside another', () => {
  const beside = { says: 'the same code since the fix in c0', file: 'b.ts', start_line: 2, end_line: 3 };
  const left = { file: 'a.ts', start_line: 8, beside };

  it('has its code and its address, as the place itself has', async () => {
    const kept = await keepCode([left, ...placesShownWith([left])], linesOf);
    const [place] = placesWithCode([left], { kept, repository: 'https://github.com/o/r', commit: 'abc' });
    expect(place!.beside).toMatchObject({ ...beside, url: 'https://github.com/o/r/blob/abc/b.ts#L2-L3' });
    expect(place!.beside!.code!.lines.map((l) => l.text)).toContain('line 2');
    expect(placesWithCode([left], { kept: null })[0]!.beside).toEqual(beside);
  });

  it('keeps neighbors apart when they are not read beside the same', async () => {
    const next = { file: 'a.ts', start_line: 9 };
    const kept = await keepCode([left, next], linesOf);
    expect(placesWithCode([left, next], { kept })).toHaveLength(2);
    expect(placesWithCode([left, { ...next, beside }], { kept })).toHaveLength(1);
  });
});

describe('why there is no code', () => {
  const places = placesWithCode([{ file: 'a.ts', start_line: 1 }], { kept: null });
  it('says who decided it, or that the analysis is from before', () => {
    expect(whyNoCode(places, null)).toMatch(/Analyze again/);
    expect(whyNoCode(places, { files: {}, off: 'repository' })).toMatch(/configuration says so/);
    expect(whyNoCode(places, { files: {}, off: 'workspace' })).toMatch(/on this server/);
    expect(whyNoCode(places, { files: {} })).toMatch(/^The code here was not kept/);
  });

  it('says nothing of a file the project does not have, or of a place that names no line', () => {
    const kept = { files: {}, absent: ['SECURITY.md'] };
    const source = { kept, repository: 'https://github.com/o/r', commit: 'abc' };
    const [missing, project] = placesWithCode([{ file: 'SECURITY.md', start_line: 1 }, { file: 'package.json' }], source);
    expect(missing!.url).toBeUndefined(); // its page would be a 404
    expect(project!.url).toBe('https://github.com/o/r/blob/abc/package.json');
    expect(whyNoCode([missing!, project!], kept)).toBeNull();
    expect([placeShown(missing!), placeShown(project!)]).toEqual([{ name: 'SECURITY.md', note: 'missing' }, { name: 'package.json' }]);
  });

  it('says nothing of the project itself, which a rule about all of it points at', () => {
    const [whole] = placesWithCode([{ file: '.', start_line: 1 }], { kept: null, repository: 'https://github.com/o/r', commit: 'abc' });
    expect(whole).toEqual({ file: '.', start_line: 1, about: { kind: 'project' } });
    expect(placeShown(whole!)).toEqual({ name: 'the whole project' });
    expect(whyNoCode([whole!], null)).toBeNull();
  });
});

describe('where a place is on its host', () => {
  const at = { file: 'src/app/(shop)/[id]/a b.ts', start_line: 10, end_line: 12 };
  const path = 'src/app/%28shop%29/%5Bid%5D/a%20b.ts';
  it.each([
    ['https://github.com/o/r.git', `https://github.com/o/r/blob/c0/${path}#L10-L12`, 'https://github.com/o/r/commit/c0'],
    ['git@github.com:o/r.git', `https://github.com/o/r/blob/c0/${path}#L10-L12`, 'https://github.com/o/r/commit/c0'],
    ['ssh://git@github.example.com:2222/o/r', `https://github.example.com/o/r/blob/c0/${path}#L10-L12`, 'https://github.example.com/o/r/commit/c0'],
    ['https://gitlab.com/group/sub/r', `https://gitlab.com/group/sub/r/-/blob/c0/${path}#L10-12`, 'https://gitlab.com/group/sub/r/-/commit/c0'],
    ['http://gitlab.example.com:8080/g/r', `http://gitlab.example.com:8080/g/r/-/blob/c0/${path}#L10-12`, 'http://gitlab.example.com:8080/g/r/-/commit/c0'],
    ['https://bitbucket.org/o/r', `https://bitbucket.org/o/r/src/c0/${path}#lines-10:12`, 'https://bitbucket.org/o/r/commits/c0'],
    ['https://ana@bitbucket.org/o/r.git', `https://bitbucket.org/o/r/src/c0/${path}#lines-10:12`, 'https://bitbucket.org/o/r/commits/c0'],
    ['https://acme@dev.azure.com/acme/My%20Shop/_git/r', `https://dev.azure.com/acme/My%20Shop/_git/r?path=/${path}&version=GCc0&line=10&lineEnd=13&lineStartColumn=1&lineEndColumn=1`, 'https://dev.azure.com/acme/My%20Shop/_git/r/commit/c0'],
    ['https://codeberg.org/o/r', `https://codeberg.org/o/r/src/commit/c0/${path}#L10-L12`, 'https://codeberg.org/o/r/commit/c0'],
  ])('%s', (address, place, commit) => {
    const repository = hostedRepository(address)!;
    expect(sourceUrl(repository, 'c0', at)).toBe(place);
    expect(commitUrl(repository, 'c0')).toBe(commit);
  });

  it('names one line, or the file', () => {
    const repository = hostedRepository('https://github.com/o/r')!;
    expect(sourceUrl(repository, 'c0', { file: 'a.ts', start_line: 3 })).toBe('https://github.com/o/r/blob/c0/a.ts#L3');
    expect(sourceUrl(repository, 'c0', { file: 'a.ts' })).toBe('https://github.com/o/r/blob/c0/a.ts');
  });

  it('is `owner/name` to GitHub\'s own tools, for a repository on github.com alone', () => {
    for (const address of ['https://github.com/o/r.git', 'git@github.com:o/r.git', 'https://github.com/o/r/']) expect(gitHubSlug(address)).toBe('o/r');
    for (const address of ['https://github.example.com/o/r', 'https://gitlab.com/o/r', '/srv/app']) expect(gitHubSlug(address)).toBeNull();
  });

  it.each([
    '/srv/app', './app', 'C:\\app', 'https://example.com/o/r', 'https://github.com/o', 'https://github.com/o/r/tree/main', 'https://user:token@github.com/o/r',
    'https://token@github.com/o/r', 'https://a-token-of-theirs@dev.azure.com/acme/shop/_git/r', 'https://dev.azure.com/acme/shop/r', 'https://ana:token@bitbucket.org/o/r', 'javascript:alert(1)//github.com/o/r', 'https://github.com/../r', '',
  ])('has no address for %j', (address) => {
    expect(hostedRepository(address)).toBeNull();
  });
});

describe('code quoted in a sentence', () => {
  it('is whole for whoever reads code spans, whatever it holds', () => {
    for (const code of ['a + b', 'query(`select ${id}`)', '``x`', '`', 'a ``` b']) {
      const pieces = inlinePieces(`It runs ${inCode(code)}, there.`);
      expect(pieces).toEqual([{ text: 'It runs ', code: false }, { text: code, code: true }, { text: ', there.', code: false }]);
    }
  });

  it('is on one line, cut when long, and shows no credential', () => {
    expect(inCode('exec(\n  `a`,\n)')).toBe('``exec( `a`, )``');
    expect(inCode('exec(\n  `a`,\n)', 11)).toBe('``exec( `a`,…``');
    expect(inCode("connect({ password: 'Sup3r-S3cret-Value' })")).toBe("`connect({ password: 'Sup3… (18 chars)' })`");
  });

  it('leaves a backtick nothing closes as it is written', () => {
    expect(inlinePieces('a ` b `` c')).toEqual([{ text: 'a ` b `` c', code: false }]);
    expect(inlinePieces('')).toEqual([]);
  });
});

describe('an excerpt without the numbers of its lines', () => {
  const file = (above: number) => [...Array.from({ length: above }, (_, i) => `import a${i} from 'a';`), ...Array.from({ length: 200 }, (_, i) => `step(${i}); // ${i} | not a number of a line`)];
  const shownAt = (above: number, from: number, to: number) => withoutLineNumbers(renderExcerpt(excerptOf(file(above), above + from, above + to)!));

  it('says the same wherever the code stands, and something else where the code does', () => {
    expect(shownAt(10, 20, 24)).toBe(shownAt(997, 20, 24)); // the numbers are wider there
    expect(shownAt(10, 20, 24)).toContain('| step(19); // 19 | not a number of a line');
    expect(shownAt(10, 20, 24)).not.toBe(shownAt(10, 21, 25));
  });

  it('keeps how many lines are not shown, and not which', () => {
    expect(shownAt(10, 20, 180)).toBe(shownAt(500, 20, 180));
    expect(shownAt(10, 20, 180)).not.toBe(shownAt(10, 20, 181));
  });
});
