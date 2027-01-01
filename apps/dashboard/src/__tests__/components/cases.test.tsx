/**
 * The code on the page: a place with its lines, what the result points at
 * marked, and an opportunity's cases. The grammars are the real ones.
 */

import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import OpportunityDetail from '../../components/opportunity-detail';
import { CodeBlock, placeName } from '../../components/code-block';
import { Places } from '../../components/cases';
import { inlinePieces } from '../../../../../packages/core/src/words';
import { highlightLines } from '../../lib/highlight';
import { codeLanguageOf } from '../../lib/code-language';
import type { OpportunityCase, PlaceWithCode } from '../../lib/api';
import { makeOpportunity } from '../fixtures';

vi.mock('@/lib/auth-context', () => ({ useAuth: () => ({ user: { userId: 'u1', username: 'ana', role: 'viewer' }, loading: false }) }));

/** A place with nothing kept of it. */
const bare: PlaceWithCode = { file: 'src/routes/search.ts', start_line: 8, url: 'https://github.com/o/r/blob/c0/src/routes/search.ts#L8' };
const place = (over: Partial<PlaceWithCode> = {}): PlaceWithCode => ({
  ...bare,
  code: { lines: [{ n: 7, text: '  // by name' }, { n: 8, text: "  await pool.query('select ' + name);" }, { n: 9, text: '' }] },
  ...over,
});

/** The lines as they are drawn: number and text, the marked ones with a star. */
const drawn = (region: HTMLElement): string[] => [...region.querySelectorAll('[data-marked], .flex')].map((line) => {
  const [n, text] = line.children;
  return `${line.hasAttribute('data-marked') ? '*' : ' '}${n!.textContent} ${text!.textContent!.replace(/^Line \d+: /, '')}`;
});

describe('how a place is reached', () => {
  const way = [
    { says: 'GET /cats', file: 'src/app.ts', start_line: 5, text: "app.get('/cats', async (req, res) => {", url: 'https://github.com/o/r/blob/c0/src/app.ts#L5' },
    { says: 'find()', file: 'src/app.ts', start_line: 6 },
  ];

  it('is a list of steps before the code they lead to, each leading to its line', () => {
    render(<Places places={[place({ way })]} />);
    const steps = within(screen.getByTestId('way')).getAllByRole('listitem');
    expect(steps.map((s) => s.textContent)).toEqual(["GET /catssrc/app.ts:5app.get('/cats', async (req, res) => {", 'find()src/app.ts:6']);
    expect(within(steps[0]!).getByRole('link', { name: 'src/app.ts:5' })).toHaveAttribute('href', way[0]!.url);
    expect(within(steps[1]!).queryByRole('link')).toBeNull();
    expect(screen.getByTestId('way').compareDocumentPosition(screen.getByRole('region')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('is not spoken of where it all happens at the place itself', () => {
    render(<Places places={[place(), place({ way: [] })]} />);
    expect(screen.queryByText('How it is reached:')).toBeNull();
  });
});

describe('a place read beside another', () => {
  it('shows both with their code, the other after it and said what it is', () => {
    const beside = { says: 'the same code since the fix in c0', file: 'src/routes/find.ts', start_line: 3, code: { lines: [{ n: 3, text: "await pool.query('select $1', [name]);" }] } };
    render(<Places places={[place({ beside })]} />);
    const [here, other] = screen.getAllByRole('region');
    expect(here).toHaveAccessibleName('Code at src/routes/search.ts:8');
    expect(other).toHaveAccessibleName('Code at src/routes/find.ts:3');
    expect(screen.getByTestId('beside')).toHaveTextContent('Beside it, the same code since the fix in c0:');
    expect(screen.getByTestId('beside')).toContainElement(other!);
  });
});

describe('how severe a place is', () => {
  it('is said on the place when it says so, open or as a row, and not when it is as severe as what lists it', () => {
    render(<Places places={[place({ severity: 'critical' }), place({ file: 'src/b.ts', severity: 'high' }), place({ file: 'src/c.ts' })]} />);
    // The first is open, the others are rows: each says its own
    expect(screen.getByText('Critical')).toBeInTheDocument();
    // A row says it on its line and, as its name, again on the bar of what it opens
    expect(screen.getAllByText('High')).toHaveLength(2);
    expect(screen.getAllByText(/^(Critical|High|Medium|Low|Info)$/)).toHaveLength(3);
  });
});

describe('a place with its code', () => {
  it('shows its lines with their numbers and marks what the result points at', async () => {
    render(<CodeBlock place={place()} />);
    const code = screen.getByRole('region', { name: 'Code at src/routes/search.ts:8' });
    expect(code).toHaveAttribute('tabindex', '0'); // it scrolls: the keyboard reaches it
    expect(drawn(code)).toEqual([' 7   // by name', "*8   await pool.query('select ' + name);", ' 9  ']);
    // The same text once it is colored
    await waitFor(() => expect(code.querySelector('.text-code-string')).toHaveTextContent("'select '"));
    expect(code.querySelector('.text-code-comment')).toHaveTextContent('// by name');
    expect(drawn(code)).toEqual([' 7   // by name', "*8   await pool.query('select ' + name);", ' 9  ']);
  });

  it('leads to it on the host, named as a person names it, and to nowhere when that is not known', () => {
    const { rerender } = render(<CodeBlock place={place()} />);
    expect(screen.getByRole('link', { name: 'Open src/routes/search.ts:8 on GitHub' })).toHaveAttribute('href', place().url);
    // copied as an editor opens it: the file and the first line
    expect(screen.getByRole('button', { name: 'Copy src/routes/search.ts:8' })).toBeInTheDocument();
    rerender(<CodeBlock place={place({ url: 'https://gitlab.example.com/o/r/-/blob/c0/a.ts' })} />);
    expect(screen.getByRole('link', { name: 'Open src/routes/search.ts:8 on gitlab.example.com' })).toBeInTheDocument();
    rerender(<CodeBlock place={{ file: bare.file, start_line: 8 }} />);
    expect(screen.queryByRole('link')).toBeNull();
  });

  it('says which lines are left out of a long construct, and where', () => {
    render(<CodeBlock place={place({ start_line: 7, end_line: 40, code: { lines: [{ n: 7, text: 'function a() {' }, { n: 40, text: '}' }], gap: { from: 8, to: 39 } } })} />);
    expect(screen.getByText('32 lines not shown (8–39)')).toBeInTheDocument();
  });

  it('is its name alone when no code was kept, and a file with its size when it is about the whole of it', () => {
    const { rerender } = render(<CodeBlock place={bare} />);
    expect(screen.queryByRole('region')).toBeNull();
    rerender(<CodeBlock place={{ file: 'src/state.ts', start_line: 1, end_line: 949, about: { kind: 'file', lines: 949 } }} />);
    expect(screen.getByText('state.ts').parentElement).toHaveTextContent('src/state.ts · 949 lines');
    rerender(<CodeBlock place={{ file: 'SECURITY.md', start_line: 1, about: { kind: 'missing' } }} />);
    expect(screen.getByText('SECURITY.md').parentElement).toHaveTextContent('SECURITY.md · missing');
    rerender(<CodeBlock place={{ file: '.', start_line: 1, about: { kind: 'project' } }} />);
    expect(screen.getByText('The whole project')).toBeInTheDocument();
    expect(screen.queryByRole('button')).toBeNull(); // it has no path to copy
  });

  it('is named as every surface names it', () => {
    expect(placeName({ file: 'a.ts' })).toBe('a.ts');
    expect(placeName({ file: 'a.ts', start_line: 3, end_line: 3 })).toBe('a.ts:3');
    expect(placeName({ file: 'a.ts', start_line: 3, end_line: 5 })).toBe('a.ts:3–5');
  });
});

describe('the colors', () => {
  it('leave every line as it is written, in every language there is one for', () => {
    const lines = ['a "b', '<b>&amp;</b> {{ x }}', '', '`${c("d")}`', "# e 'f", '\t/* g', '*/ h'];
    for (const file of ['a.ts', 'a.jsx', 'a.py', 'a.go', 'a.json', 'a.yml', 'a.toml', 'a.vue', 'a.css', 'a.sql', 'a.sh', 'A.java', 'a.rb', 'a.php', 'a.rs', 'a.cs', 'Dockerfile', '.env.local']) {
      const language = codeLanguageOf(file);
      expect(language, file).not.toBeNull();
      expect(highlightLines(lines, language!).map((pieces) => pieces.map((p) => p.text).join('')), file).toEqual(lines);
    }
    expect(codeLanguageOf('LICENSE')).toBeNull();
    expect(codeLanguageOf('a.constructor')).toBeNull();
  });

  it('what is written inside a template string is code again', () => {
    expect(highlightLines(['`a ${b} c`'], 'typescript')[0]).toEqual([{ text: '`a ', kind: 'string' }, { text: '${b}' }, { text: ' c`', kind: 'string' }]);
  });
});

describe('the cases of an opportunity', () => {
  const caseOf = (i: number): OpportunityCase => ({
    finding_id: `f${i}`, statement: `Case ${i} uses \`eval\`.`, severity: 'high', evidence: [],
    locations: [place({ file: `src/${i}.ts`, start_line: 8 })],
  });

  it('shows the first with its code and the others as a line each that opens, one by one or all, and says how many there are', () => {
    render(<OpportunityDetail opportunity={{ ...makeOpportunity(), cases: [1, 2, 3, 4, 5].map(caseOf), case_count: 120, code_note: null }} />);
    expect(screen.getByRole('heading', { name: 'What is wrong, and where (120)' })).toBeInTheDocument();
    const cases = screen.getByTestId('cases');
    const rows = [...cases.querySelectorAll('details')];
    // A line is the place and what is written there; the statement and the code around it are inside
    expect(rows.map((row) => row.querySelector('summary')!.textContent)).toEqual([2, 3, 4, 5].map((i) => `src/${i}.ts:8await pool.query('select ' + name);`));
    expect(rows.every((row) => !row.open)).toBe(true);
    expect(rows[0]).toHaveTextContent('Case 2 uses eval.');
    expect(within(rows[0]!).getByRole('region', { name: 'Code at src/2.ts:8', hidden: true })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Open every place' }));
    expect(cases.querySelectorAll('details')).toHaveLength(0);
    expect(within(cases).getAllByRole('region')).toHaveLength(5);
    fireEvent.click(screen.getByRole('button', { name: 'Open the first alone' }));
    expect(cases.querySelectorAll('details')).toHaveLength(4);
    expect(screen.getByText(/The 5 most severe of 120 findings/)).toBeInTheDocument();
  });

  it('says of each closed one how severe it is where they are not all alike, and nothing where they are', () => {
    const summaries = (severities: OpportunityCase['severity'][]) => {
      const { unmount } = render(<OpportunityDetail opportunity={{ ...makeOpportunity(), cases: severities.map((severity, i) => ({ ...caseOf(i), severity })), case_count: severities.length, code_note: null }} />);
      const said = [...screen.getByTestId('cases').querySelectorAll('summary')].map((row) => /Critical|High|Medium/.exec(row.textContent ?? '')?.[0] ?? null);
      unmount();
      return said;
    };
    expect(summaries(['critical', 'high', 'medium'])).toEqual(['High', 'Medium']);
    expect(summaries(['high', 'high', 'high'])).toEqual([null, null]);
  });

  it('puts the model\'s reading beside the code it read, and keeps in the explanation only what has none here', () => {
    const reading = { priority: 'p', effort: 'e', summary: 's', steps: [], caveats: [], model: 'm', generated_at: '2026-11-27T20:30:00.000Z' };
    render(<OpportunityDetail opportunity={{
      ...makeOpportunity({ explanation: { ...reading, findings: [
        { location: 'src/1.ts:8', verdict: 'confirmed', reason: 'It runs what the request sent.' },
        { location: 'src/9.ts:8', verdict: 'unclear', reason: 'Not here any more.' },
      ] } }),
      cases: [caseOf(1)], case_count: 1, code_note: null,
    }} />);
    expect(within(screen.getByTestId('cases')).getByTestId('reading')).toHaveTextContent('Confirmed It runs what the request sent.');
    expect(within(screen.getByTestId('explanation-findings')).getAllByRole('listitem').map((li) => li.textContent)).toEqual(['src/9.ts:8Unclear Not here any more.']);
  });

  it('keeps a reading beside its code when the explanation it was part of is gone', () => {
    render(<OpportunityDetail opportunity={{
      ...makeOpportunity({ readings: [{ location: 'src/1.ts:8', verdict: 'likely_false_positive', reason: 'The wrapper sets one.' }] }),
      cases: [caseOf(1)], case_count: 1, code_note: null,
    }} />);
    expect(within(screen.getByTestId('cases')).getByTestId('reading')).toHaveTextContent('The wrapper sets one.');
    expect(screen.queryByTestId('explanation-findings')).toBeNull();
  });

  it('says why there is no code, with the commits a rule counted beside the place', () => {
    render(<OpportunityDetail opportunity={{
      ...makeOpportunity(), case_count: 1, code_note: 'No code is kept: the repository’s configuration says so (`output.code`).',
      cases: [{ ...caseOf(1), locations: [bare], evidence: [{
        id: 'e1', type: 'historical', source: 'rule:x', description: 'src/1.ts: 1 commit', entity_ids: [], collected_at: '2026-11-27T20:25:41.673Z', confidence: 0.6,
        data: { total: 1, commits: [{ id: '5f3a2b1c9d', at: '2026-03-08T10:00:00.000Z', subject: 'fix: upload', fix: true }] },
      }] }],
    }} />);
    expect(screen.getByText(/No code is kept/)).toHaveTextContent('(output.code)');
    expect(within(screen.getByRole('list', { name: 'Commits counted' })).getByRole('listitem')).toHaveTextContent('fix: upload');
    expect(screen.queryByRole('heading', { name: /^Evidence/ })).toBeNull();
  });

  it('a place with no code is not hidden behind a row that would open on its name alone', () => {
    const { container } = render(<Places places={[1, 2, 3, 4, 5].map((i) => ({ ...(i === 5 ? place() : bare), file: `src/${i}.ts` }))} />);
    expect(container.querySelectorAll('details')).toHaveLength(1);
    // its name is written in pieces (a path wraps after a slash, its lines stay whole): read as one
    expect(screen.getByText((_, el) => el?.tagName === 'SPAN' && el.textContent === '4.ts:8')).toBeVisible();
  });

  it('a case with no line of code says on its row what is wrong there', () => {
    render(<OpportunityDetail opportunity={{ ...makeOpportunity(), cases: [caseOf(1), { ...caseOf(2), locations: [bare] }], case_count: 2, code_note: null }} />);
    expect(screen.getByTestId('cases').querySelector('summary')).toHaveTextContent(/^src\/routes\/search\.ts:8\s*Case 2 uses eval\.$/);
  });

  it('a finding of hundreds of places lists a few, then the first hundred, and says how many more there are', () => {
    const { container } = render(<Places places={Array.from({ length: 278 }, (_, i) => ({ ...(i < 100 ? place() : bare), file: `src/${i}.ts` }))} />);
    expect(container.querySelectorAll('details')).toHaveLength(6);
    fireEvent.click(screen.getByRole('button', { name: 'Show 93 more' }));
    expect(container.querySelectorAll('details')).toHaveLength(99);
    expect(screen.getByText('and 178 more places')).toBeInTheDocument();
  });
});

describe('code quoted in a sentence', () => {
  it('is whole when it holds a backtick, as the engine quotes it', () => {
    expect(inlinePieces('Runs ``q(`${id}`)`` there')).toEqual([{ text: 'Runs ', code: false }, { text: 'q(`${id}`)', code: true }, { text: ' there', code: false }]);
    expect(inlinePieces('Runs `` `x` `` there')[1]).toEqual({ text: '`x`', code: true });
    expect(inlinePieces('a ` b')).toEqual([{ text: 'a ` b', code: false }]);
  });
});
