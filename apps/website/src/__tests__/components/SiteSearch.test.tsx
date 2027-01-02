/** The search of the site: what it finds, in which order, and how it is worked by keys alone. */

import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SiteSearch } from '@/components/SiteSearch';
import { searchOf } from '@/lib/search';
import { searchIndex } from '@/lib/twins';
import { COMMANDS, MCP, OPERATIONS } from '@/lib/references';
import { PAGES } from '@/lib/pages';
import { RULES } from '@/lib/results';
import { PRODUCT } from '@/lib/product';

const push = vi.fn();
vi.mock('next/navigation', () => ({ useRouter: () => ({ push }) }));

const ENTRIES = searchIndex();
const find = searchOf(ENTRIES);
const first = (asked: string): string | undefined => find(asked)[0]?.at;

describe('what the search finds', () => {
  it('holds every page, rule, command, operation and tool of the site, each once', () => {
    const at = ENTRIES.map((e) => e.at);
    expect(new Set(at).size).toBe(at.length);
    for (const p of PAGES) expect(at).toContain(p.path);
    for (const r of RULES) expect(at).toContain(r.page);
    for (const c of COMMANDS.commands) expect(at).toContain(`/docs/cli-reference#${c.name.split('|')[0]}`);
    for (const t of MCP.tools) expect(at).toContain(`/docs/mcp#${t.name}`);
    expect(at.filter((a) => a.startsWith('/docs/api-reference#')).length).toBeGreaterThan(OPERATIONS.length);
    for (const e of ENTRIES) expect(e.title, e.at).not.toBe('');
  });

  it('puts what is called so before what mentions it', () => {
    expect(first('mcp server')).toBe('/docs/mcp');
    expect(first('getting started')).toBe('/docs/getting-started');
    expect(first('check_change_here')).toBe('/docs/mcp#check_change_here');
    expect(first('POST /api/v1/analyze')).toBe('/docs/api-reference#post-api-v1-analyze');
    // A rule by its id: what the rules say of it, and the real result it found
    for (const r of RULES) expect(find(r.id).slice(0, 2).map((f) => f.at), r.id).toContain(r.page);
    expect(find('zzqx')).toEqual([]);
    expect(find('  ')).toEqual([]);
    expect(find(PRODUCT.id).length).toBeLessThanOrEqual(20);
  });

  // What people ask of a product like this one, in their words: the answer is among the first they see
  it.each([
    ['what does it cost', '/#pricing'],
    ['pricing', '/#pricing'],
    ['license', '/#pricing'],
    ['sql injection', '/docs/rules/security/sql-built-from-input'],
    ['ssrf', '/docs/rules/security/request-chooses-server-url'],
    ['xss', '/docs/rules/security/html-injection'],
    ['idor', '/docs/rules/security/privileged-query-from-request'],
    ['CWE-89', '/docs/rules/security/sql-built-from-input'],
    ['n+1', '/docs/rules/performance/sequential-await-in-loop'],
    ['bus factor', '/docs/rules/architecture/knowledge-concentration'],
    ['how do I suppress a finding', '/docs/getting-started#suppress-a-finding'],
    ['pull request check', '/docs/pull-requests'],
    ['gitlab', '/docs/pull-requests#in-gitlab-ci-cd'],
    ['azure pipelines', '/docs/pull-requests#in-azure-pipelines'],
    ['install', '/docs/getting-started#install'],
    ['--fail-on', '/docs/cli-reference#gate'],
    ['exit code', '/docs/cli-reference#gate'],
    ['docker', '/docs/deployment#docker-compose'],
    ['self host', '/docs/deployment'],
    ['telemetry', '/docs/your-data#sent'],
    ['cursor', '/docs/mcp#connect-it-to-your-server'],
    ['which languages', '/docs/limits#not-every-rule-reads-every-language'],
    ['sso', '/docs/api-reference#sso'],
    ['single sign on', '/docs/api-reference#sso'],
    ['vulnerabilty', '/contact#report-a-security-vulnerability'],
    ['report a bug', '/contact#report-a-bug'],
    ['false positive report', '/contact#report-a-wrong-rule'],
    ['dark mode', '/changelog#light-and-dark'],
    ['sonarqube', '/compare/sonarqube'],
    [`semgrep vs ${PRODUCT.id}`, '/compare/semgrep'],
    ['alternatives', '/compare'],
    ['compare', '/compare'],
  ])('answers "%s"', (asked, at) => {
    expect(find(asked).slice(0, 5).map((f) => f.at)).toContain(at);
  });

  it('lets no pages that are alike fill the first places, and leaves the parts of one page as they are', () => {
    const on = (page: string, n: number, part = '/') => ({ at: `/${page}${part}${n}`, page, title: `${page} ${n}`, words: page === 'many' ? 'needle needle needle' : 'a needle in a good many other words' });
    const found = searchOf([on('many', 1), on('many', 2), on('many', 3), on('one', 1)])('needle').map((f) => f.page);
    expect(found).toEqual(['many', 'many', 'one', 'many']);
    expect(searchOf([on('many', 1, '#'), on('many', 2, '#'), on('many', 3, '#'), on('one', 1)])('needle').map((f) => f.page)).toEqual(['many', 'many', 'many', 'one']);
  });

  it('shows the words around what was asked for', () => {
    const entry = { at: '/a', page: 'A', title: 'A', words: `${'before '.repeat(40)}needle ${'after '.repeat(40)}`.trim() };
    const [found] = searchOf([entry])('needle');
    expect(found!.around).toMatch(/^…before .*needle after .*…$/);
    expect(found!.around.length).toBeLessThan(125);
    expect(found!.met).toEqual(['needle']);
    expect(searchOf([{ ...entry, words: 'needle here' }])('needle')[0]!.around).toBe('needle here');
  });
});

describe('the search box', () => {
  beforeEach(() => { push.mockReset(); vi.stubGlobal('fetch', vi.fn(async () => Response.json(ENTRIES))); });
  afterEach(() => { document.body.innerHTML = ''; vi.unstubAllGlobals(); });

  it('is opened by a key, worked by the arrows and Enter, and asks this site alone, once', async () => {
    render(<SiteSearch />);
    expect(fetch).not.toHaveBeenCalled();
    fireEvent.keyDown(window, { key: '/' });
    const box = screen.getByRole('combobox', { name: 'Search the site' });
    fireEvent.change(box, { target: { value: 'gate' } });
    const options = await waitFor(() => { const all = within(screen.getByRole('listbox')).getAllByRole('option'); expect(all.length).toBeGreaterThan(1); return all; });
    expect(options[0]).toHaveAttribute('aria-selected', 'true');
    expect(within(options[0]!).getAllByText('gate', { selector: 'mark' }).length).toBeGreaterThan(0);
    expect(box).toHaveAttribute('aria-activedescendant', options[0]!.id);
    fireEvent.keyDown(box, { key: 'ArrowDown' });
    expect(box).toHaveAttribute('aria-activedescendant', options[1]!.id);
    fireEvent.keyDown(box, { key: 'Enter' });
    expect(push).toHaveBeenCalledWith(find('gate')[1]!.at);
    fireEvent.keyDown(window, { key: 'k', ctrlKey: true });
    expect(screen.getByRole('combobox')).toHaveValue('');
    expect(vi.mocked(fetch).mock.calls.map(([address]) => address)).toEqual(['/search.json']);
    // One that never answers is given up, and said
    expect(vi.mocked(fetch).mock.calls[0]![1]?.signal).toBeInstanceOf(AbortSignal);
  });

  it('leaves the key to whoever is writing, and says what happened when there is nothing to show', async () => {
    render(<><input aria-label="Other" /><SiteSearch /></>);
    fireEvent.keyDown(screen.getByLabelText('Other'), { key: '/' });
    expect(document.querySelector('dialog')).not.toHaveAttribute('open');
    fireEvent.click(screen.getByRole('button', { name: /Search/ }));
    fireEvent.change(screen.getByRole('combobox'), { target: { value: 'zzqx' } });
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('Nothing on this site has “zzqx”.'));
  });

  it('says that it could not be loaded, and tries again when it is opened again', async () => {
    vi.mocked(fetch).mockRejectedValueOnce(new Error('offline'));
    render(<SiteSearch />);
    fireEvent.keyDown(window, { key: '/' });
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('could not be loaded'));
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    fireEvent.keyDown(window, { key: '/' });
    fireEvent.change(screen.getByRole('combobox'), { target: { value: 'gate' } });
    await waitFor(() => expect(screen.getAllByRole('option').length).toBeGreaterThan(1));
  });
});
