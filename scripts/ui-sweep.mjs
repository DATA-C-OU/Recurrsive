#!/usr/bin/env node
/**
 * Every page of the dashboard, signed in, at each width and in both themes,
 * in a real browser: what a person sees and what an assistive technology reads.
 *
 *   SWEEP_URL=https://app.example.com SWEEP_USER=… SWEEP_PASSWORD=… node scripts/ui-sweep.mjs
 *
 * For each page and view it records the page's title and main heading, the
 * WCAG 2.1 A and AA violations axe finds, whether the page scrolls sideways
 * (in the first view, at every width from 320 to 1920 pixels too: a layout
 * breaks between the widths somebody looks at),
 * what under a page's title starts further out than it, the one thing to do offered twice, console errors, requests the page made that failed, and a screenshot; and
 * it reports a page with no title and two pages that share one (a tab, the
 * history and a screen reader tell pages apart by it; a page is where a visit
 * ended, so an address that redirects is the page it leads to). The pages a person sees before signing in
 * come first (sign-in, an invitation that is no longer valid); then
 * workspace pages are visited for every role the account may see; project
 * pages for each project (SWEEP_PROJECTS: slugs, comma-separated; default all),
 * with the first opportunity, finding and system-map entity each lists links to.
 * Every tab a page has is visited as well.
 * With SWEEP_FAILS, every page is also visited on a phone while the server
 * fails each of its readings: it has to say so, and stand (FAILING below).
 * What opens over a page (the palette, the account's menu, a decision's form,
 * the website's search) is read open as well (`OPENED`, `OPENED_ON_THE_SITE`).
 *
 * A public site (the website) is swept the same way without an account:
 * SWEEP_PAGES lists its paths (comma-separated), or is `sitemap` for the
 * pages the site's own /sitemap.xml lists (so a page added to the site is
 * swept without anyone remembering to list it here); nothing is signed in to.
 * SWEEP_ALIKE names addresses under which one template draws every page (such
 * as `/docs/rules/`): of a sitemap's pages under one, a few are swept, evenly
 * apart.
 *
 * SWEEP_VIEWS: widths, `-dark` after one for the dark theme (the choice a person
 * makes in the page, kept as the page keeps it); default "1440,390,1440-dark". SWEEP_OUT: where the report and
 * screenshots go (default a temporary directory). SWEEP_EXECUTABLE: a browser
 * to launch instead of Playwright's own. The account is signed out at the end;
 * credentials are read from the environment and never printed.
 *
 * Exit code: 0 when no page has a violation, sideways scroll, console error or
 * failed request, asks late for no picture of its first screen, says that
 * nothing on its way may rewrite it (`Cache-Control: no-transform`), gets no
 * long text uncompressed and fetches no picture it does not show; 1 otherwise; 2 when the sweep itself could not run.
 */

import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const AXE = readFileSync(require.resolve('axe-core/axe.min.js'), 'utf8');

const BASE = (process.env.SWEEP_URL ?? 'http://localhost:3001').replace(/\/$/, '');
const USER = process.env.SWEEP_USER;
const PASSWORD = process.env.SWEEP_PASSWORD;
const VIEWS = (process.env.SWEEP_VIEWS ?? '1440,390,1440-dark').split(',').map((v) => {
  const m = /^(\d+)(-dark)?$/.exec(v.trim());
  if (!m) throw new Error(`SWEEP_VIEWS holds "${v}": a view is a width, or a width and -dark`);
  return { name: m[0], width: Number(m[1]), theme: m[2] ? 'dark' : 'light' };
});
const ONLY = process.env.SWEEP_PROJECTS?.split(',').map((s) => s.trim()).filter(Boolean);
const OUT = process.env.SWEEP_OUT ?? mkdtempSync(join(tmpdir(), 'recurrsive-sweep-'));

/** The paths of the pages a site's sitemap lists, on this address (the sitemap names them on the site's own). */
async function sitemapPages() {
  const response = await fetch(`${BASE}/sitemap.xml`);
  if (!response.ok) throw new Error(`${BASE}/sitemap.xml answered ${response.status}`);
  const paths = [...(await response.text()).matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => new URL(m[1].trim()).pathname);
  if (paths.length === 0) throw new Error(`${BASE}/sitemap.xml lists no page`);
  return afewAlike([...new Set(paths)]);
}
/** Pages swept of those one template draws, at most: what one of them has wrong, most have. */
const ALIKE_SWEPT = 5;
/** The pages, of those under an address of SWEEP_ALIKE a few: the first, the last and as many evenly between. */
function afewAlike(paths) {
  return (process.env.SWEEP_ALIKE?.split(',') ?? []).filter(Boolean).reduce((left, under) => {
    const alike = left.filter((p) => p.startsWith(under));
    const kept = new Set(Array.from({ length: ALIKE_SWEPT }, (_, i) => alike[Math.round((i * (alike.length - 1)) / (ALIKE_SWEPT - 1))]));
    return left.filter((p) => !p.startsWith(under) || kept.has(p));
  }, paths);
}
const listedPages = process.env.SWEEP_PAGES?.split(',').map((s) => s.trim()).filter(Boolean);
const PUBLIC = listedPages?.includes('sitemap') ? [...new Set([...await sitemapPages(), ...listedPages.filter((p) => p !== 'sitemap')])] : listedPages;
if (!PUBLIC && (!USER || !PASSWORD)) {
  console.error('SWEEP_USER and SWEEP_PASSWORD name the account the sweep signs in as (or SWEEP_PAGES lists the pages of a public site).');
  process.exit(2);
}
mkdirSync(join(OUT, 'shots'), { recursive: true });

/** Before signing in. A link that opens nothing shows what a person with one that was used or ran out sees. */
const SIGNED_OUT = ['/login', '/link#not-a-link'];
/** A page that is not there: what a person with a mistyped or an old address sees, on the site and in the dashboard. */
const NOT_THERE = '/no-page-here';
/**
 * A failed request a page makes on purpose, and handles: the link it is shown opens nothing; and the page that
 * is not there, which answers 404 as it should.
 */
const EXPECTED = [/^404 POST \/api\/v1\/links\/open$/, new RegExp(`^404 GET ${NOT_THERE}$`)];
/**
 * The dashboard's pages, read from its one definition of them
 * (apps/dashboard/src/lib/navigation.ts), so a page added there is swept
 * without anyone remembering to list it here.
 */
function navigationPages(block) {
  const source = readFileSync(new URL('../apps/dashboard/src/lib/navigation.ts', import.meta.url), 'utf8');
  const start = source.indexOf(`export const ${block}`);
  const pages = start < 0 ? [] : [...source.slice(start, source.indexOf('];', start)).matchAll(/href: '([^']*)'/g)].map((m) => m[1]);
  if (pages.length === 0) throw new Error(`No pages found in ${block} (apps/dashboard/src/lib/navigation.ts)`);
  return pages;
}
/** The workspace's pages, and those reached from them rather than from the navigation. */
const WORKSPACE = [...new Set([...navigationPages('WORKSPACE_NAV'), '/projects', '/account', '/connect', NOT_THERE])];
const PROJECT = [...navigationPages('PROJECT_NAV'), '/search?q=server'];
/** The detail pages a project's lists link to: the first of each is visited. */
const DETAILS = [['/opportunities', /\/opportunities\/[^/?#]+$/], ['/findings', /\/findings\/[^/?#]+$/], ['/system-map?tab=list', /\/system-map\/[^/?#]+$/]];

const shotName = (path, view) => `${(path.replace(/^\//, '').replace(/[^a-z0-9]+/gi, '_') || 'home').slice(0, 80)}-${view}.png`;

async function signIn(page) {
  await page.goto(`${BASE}/login`, { waitUntil: 'networkidle' });
  await page.fill('#login-username', USER);
  await page.fill('#login-password', PASSWORD);
  await page.click('button[type=submit]');
  await page.waitForURL((u) => !u.pathname.startsWith('/login'), { timeout: 30_000 });
}

/** Links on the current page whose path matches, in the order they appear. */
async function linksMatching(page, pattern) {
  const hrefs = await page.$$eval('a[href]', (as) => as.map((a) => new URL(a.getAttribute('href'), location.href).pathname));
  return [...new Set(hrefs.filter((h) => pattern.test(h)))];
}

/** The tabs of the page that is open, other than the one it opens with: each is a view of its own at an address of its own. */
async function tabsOf(page) {
  return page.$$eval('main nav a[href*="tab="], nav a[href*="tab="]', (as) => [...new Set(as.map((a) => new URL(a.getAttribute('href'), location.href)).filter((u) => u.pathname === location.pathname).map((u) => `${u.pathname}${u.search}`))]);
}

/** An opportunity's page with the fix the model writes of its first case, asked for where nobody did yet. */
const written = (title, what) => async (page) => {
  await page.getByRole('link', { name: title }).click();
  const ask = page.getByRole('button', { name: 'Write a fix' }).first();
  await ask.or(page.getByTestId(what)).first().waitFor();
  if (await ask.count()) await ask.click();
  await page.getByTestId(what).waitFor({ timeout: 60_000 });
};

/** What a person opens on a page, which no address shows: each on a project's page, by the name it is reported under. */
const OPENED = [
  { on: '/system-map', what: 'a part opened', open: (page) => page.getByTestId('part').first().locator('summary').first().click() },
  { on: '/opportunities', what: 'the palette open', open: (page) => page.getByRole('button', { name: 'Search or go to…' }).click() },
  { on: '/opportunities', what: 'the palette searching', open: async (page) => {
    await page.keyboard.press('Control+k');
    await page.getByRole('combobox', { name: /go to a page/ }).fill('server');
    await page.getByRole('group', { name: 'Code' }).waitFor();
  } },
  // Asked only where the check's own model answers (SWEEP_ASKS): a sweep of a live site spends nothing of its budget
  ...(process.env.SWEEP_ASKS ? [{ on: '/opportunities', what: 'an answer and a change it proposes', open: async (page) => {
    await page.getByRole('button', { name: 'Ask', exact: true }).click();
    const again = page.getByRole('button', { name: /new conversation/i });
    if (await again.count()) await again.first().click();
    await page.getByRole('textbox', { name: /^Ask about/ }).fill('Accept the first one');
    await page.getByRole('button', { name: 'Ask', exact: true }).last().click();
    await page.getByText(/^Written by/).last().waitFor();
    await page.getByRole('button', { name: /^Accept/ }).last().waitFor();
  } },
  { on: '/opportunities', what: 'a fix the rules proved', open: written(/SQL built from request input/, 'fix-proven') },
  { on: '/opportunities', what: 'a change the rules did not take', open: written(/Dynamic code evaluation/, 'fix-unproven') }] : []),
  { on: '/opportunities', what: 'the keys listed', open: (page) => page.keyboard.press('?') },
  { on: '/opportunities', what: 'the account menu open', open: (page) => page.getByRole('button', { name: /account menu/ }).click() },
  { on: '/opportunities', what: 'an opportunity whose place is reached step by step', open: async (page) => {
    await page.getByRole('link', { name: /Work that holds the server/ }).click();
    await page.getByTestId('way').waitFor();
  } },
  { on: '/opportunities', what: 'several selected, to be rejected', open: async (page) => {
    await page.getByRole('checkbox', { name: 'Select all' }).check();
    await page.getByRole('group', { name: 'Decide on the selected opportunities' }).getByRole('button', { name: /^Reject/ }).click();
  } },
];

/** What a person opens on a page of the website. */
const OPENED_ON_THE_SITE = [
  { on: '/docs', what: 'the search open', open: (page) => page.getByRole('button', { name: 'Search' }).click() },
  { on: '/docs', what: 'the search answering', open: async (page) => {
    await page.keyboard.press('/');
    await page.getByRole('combobox', { name: 'Search the site' }).fill('exit code');
    await page.getByRole('option').first().waitFor();
  } },
];

/** Text this long that is sent as it is costs whoever waits for it: compressed, it is a fifth. */
const WORTH_COMPRESSING = 4096;
const IS_TEXT = /^(?:text\/(?!event-stream)|application\/(?:json|javascript|manifest)|image\/svg)/;

/** The answers of the site that a page got uncompressed, though they are long text, as they are weighed. */
const unpacked = new WeakMap();
function weighed(page) {
  const its = [];
  unpacked.set(page, its);
  page.on('response', (r) => {
    const { 'content-type': type = '', 'content-encoding': encoding } = r.headers();
    if (encoding || r.status() !== 200 || !IS_TEXT.test(type) || !r.url().startsWith(BASE)) return;
    its.push(r.body().then((body) => (body.length >= WORTH_COMPRESSING ? [`${Math.round(body.length / 1024)} KB: ${new URL(r.url()).pathname}`] : []), () => [])); // gone with its page: weighed on another view
  });
}

/** The widths a page has to fit: from the narrowest WCAG asks for (1.4.10, 320 pixels) to a wide screen. */
const WIDTHS = Array.from({ length: 41 }, (_, i) => 320 + i * 40);

const TOO_WIDE_BY = () => new Promise((done) => requestAnimationFrame(() => done(document.documentElement.scrollWidth - document.documentElement.clientWidth)));

/** Where a page is wider than its window, as the window goes through every width: runs of widths, each with by how much at most. */
async function tooWide(page) {
  const { width, height } = page.viewportSize();
  const runs = [];
  let last = null;
  for (const at of WIDTHS) {
    await page.setViewportSize({ width: at, height });
    let by = await page.evaluate(TOO_WIDE_BY);
    // What is drawn to its box's size (a chart) follows the window a moment later
    if (by > 0) by = await page.waitForTimeout(300).then(() => page.evaluate(TOO_WIDE_BY));
    if (by <= 0) last = null;
    else if (last) Object.assign(last, { to: at, by: Math.max(last.by, by) });
    else runs.push(last = { from: at, to: at, by });
  }
  await page.setViewportSize({ width, height });
  return runs;
}

/**
 * A page while the server fails what it reads: the projects and who is signed in are known, and everything else is
 * answered as the server answers for its own fault. A page that hides it shows nothing as if there were nothing.
 */
const FAILING = { name: '390-failing', width: 390, theme: 'light' };
const STILL_ANSWERED = /^\/api\/v1\/(?:projects|auth\/.*|setup.*)$/;
/** What the frame around every page reads (whether there is a model to ask, what runs): the page of an address that is not there reads nothing else. */
const readByTheFrame = new Set();
/** Read to decide whether to offer an admin something: when it cannot be, nothing is offered, and nothing shown is wrong. */
const ONLY_OFFERS = new Set(['500 GET /api/v1/config on /', '500 GET /api/v1/config on /projects']);
async function failReadings(context) {
  await context.route((url) => url.pathname.startsWith('/api/v1/') && !STILL_ANSWERED.test(url.pathname), (route) =>
    (route.request().method() === 'GET' ? route.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ error: 'Internal Server Error', message: 'An unexpected error occurred.' }) }) : route.continue()));
}

/** What one page says and how it behaves in one view, as it is or with something opened on it. */
async function visit(page, path, view, errors, failed, opened) {
  errors.length = 0;
  failed.length = 0;
  unpacked.get(page).length = 0;
  const response = await page.goto(`${BASE}${path}`, { waitUntil: 'networkidle', timeout: 60_000 });
  // What the page says of its own keeping: a CDN that adds a script to the pages it passes leaves alone one that says
  // no-transform (packages/pages/unaltered.ts). Read off the answer that became the page, after any redirect.
  const caching = (await response?.headerValue('cache-control')) ?? '';
  // Pages that load in steps settle on their content, not on the first paint
  await page.waitForTimeout(400);
  if (opened) {
    await opened.open(page);
    await page.waitForTimeout(200);
  }
  const overflow = await page.evaluate(TOO_WIDE_BY);
  // A picture in the first screen that the page asks for only once it is laid out comes after everything around it. Of two
  // drawn one for each theme, the dark one may: asked for with the page, it would cost every reader a picture they do not see
  const late = opened ? [] : await page.evaluate(() => [...document.images].filter((i) => i.loading === 'lazy' && !i.closest('.only-dark') && i.getBoundingClientRect().height > 0 && i.getBoundingClientRect().top < innerHeight).map((i) => i.currentSrc.slice(0, 80)));
  // A picture asked for ahead (a preload, said by the page or by one it only fetched) that nothing here shows
  const unseen = opened ? [] : await page.evaluate(() => {
    const shown = new Set([...document.images].map((i) => i.currentSrc));
    return performance.getEntriesByType('resource').filter((r) => r.initiatorType === 'link' && /\.(?:webp|png|jpe?g|avif|gif)$/.test(new URL(r.name).pathname) && !shown.has(r.name)).map((r) => new URL(r.name).pathname);
  });
  // What stands under a page's title starts where it does: a box drawn further out is out of line with all there is
  const outOfLine = opened ? [] : await page.evaluate(() => {
    const top = document.querySelector('header[aria-label="Page header"]');
    const from = top?.querySelector('h1')?.getBoundingClientRect().left;
    if (from === undefined) return [];
    const drawn = (e) => { const s = getComputedStyle(e); return e.getClientRects().length > 0 && (!/^(?:transparent|rgba\(.*, 0\))$/.test(s.backgroundColor) || (parseFloat(s.borderLeftWidth) > 0 && !/^(?:transparent|rgba\(.*, 0\))$/.test(s.borderLeftColor))); };
    return [...top.querySelectorAll('*')].filter((e) => drawn(e) && e.getBoundingClientRect().left < from - 1).map((e) => `${(e.textContent.trim() || e.tagName).slice(0, 40)}, by ${Math.round(from - e.getBoundingClientRect().left)}px`);
  });
  // One thing to do is offered once: twice, a person wonders what the other does
  const offeredTwice = await page.evaluate(() => {
    const said = [...document.querySelectorAll('main .bg-brand:is(a, button)')].filter((e) => e.getClientRects().length > 0).map((e) => e.textContent.trim());
    return [...new Set(said.filter((what, i) => said.indexOf(what) !== i))];
  });
  const title = await page.title();
  // Where it ended: a redirect, or what was opened, can lead to another page
  const at = new URL(page.url()).pathname;
  const h1 = (await page.locator('h1').allInnerTexts()).map((t) => t.replace(/\s+/g, ' ').trim());
  // Run from outside the page: a page whose policy allows no script is checked as any other
  await page.evaluate(AXE);
  const axe = await page.evaluate(async () => {
    // eslint-disable-next-line no-undef
    const r = await window.axe.run(document, { runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'] }, resultTypes: ['violations'] });
    return r.violations.map((v) => ({ id: v.id, impact: v.impact, help: v.help, nodes: v.nodes.length, targets: v.nodes.slice(0, 3).map((n) => n.target.join(' ')) }));
  });
  const theme = await page.evaluate(() => getComputedStyle(document.documentElement).colorScheme);
  // A page with no choice of its own (a report, the API's) is drawn in both, as the device asks
  if (theme !== view.theme && theme !== 'light dark') errors.push(`drawn in ${theme} where ${view.theme} was chosen`);
  // What was refused on purpose is told to whoever reads the page
  const refused = view === FAILING ? [...new Set(failed.filter((f) => f.startsWith('500 ')))] : [];
  if (path === NOT_THERE) refused.forEach((f) => readByTheFrame.add(f));
  const its = refused.filter((f) => !readByTheFrame.has(f) && !ONLY_OFFERS.has(`${f} on ${path}`));
  const told = its.length === 0 || (await page.evaluate(() => [...document.querySelectorAll('[role=alert]')].some((e) => e.textContent.trim() !== '' && e.getBoundingClientRect().height > 0)));
  const silent = told ? [] : its;
  const expected = view === FAILING ? [...EXPECTED, /^500 GET \/api\/v1\//] : EXPECTED;
  const shot = shotName(opened ? `${path} ${opened.what}` : path, view.name);
  // What is open stands in the window, not on the length of the page
  await page.screenshot({ path: join(OUT, 'shots', shot), fullPage: !opened });
  // Asked last: the page is drawn anew at each width
  const wide = view === VIEWS[0] && !opened ? await tooWide(page) : [];
  return {
    path, silent, ...(opened ? { opened: opened.what } : {}), ...(at !== path ? { at } : {}), view: view.name, status: response?.status() ?? null, title, h1, overflow, outOfLine, offeredTwice, wide, axe, late, unseen,
    caching, mayBeRewritten: !caching.split(',').some((directive) => directive.trim().toLowerCase() === 'no-transform'),
    // A console error that only reports a refused request the page expects says nothing more than the request
    consoleErrors: errors.filter((e) => !(failed.some((f) => expected.some((x) => x.test(f))) && /status of [45]\d\d/.test(e))),
    failedRequests: failed.filter((f) => !expected.some((x) => x.test(f))),
    uncompressed: [...new Set((await Promise.all(unpacked.get(page))).flat())],
    screenshot: join('shots', shot),
  };
}

const browser = await chromium.launch(process.env.SWEEP_EXECUTABLE ? { executablePath: process.env.SWEEP_EXECUTABLE, args: ['--no-sandbox'] } : {});
const pages = [];
let exit = 0;
try {
  for (const view of process.env.SWEEP_FAILS ? [...VIEWS, FAILING] : VIEWS) {
    const context = await browser.newContext({ viewport: { width: view.width, height: view.width >= 1024 ? 900 : 844 }, deviceScaleFactor: 1, colorScheme: view.theme });
    // As a person's own choice in the page is kept (packages/brand/theme.ts)
    if (view.theme !== 'light') await context.addInitScript((theme) => localStorage.setItem('recurrsive-theme', theme), view.theme);
    const page = await context.newPage();
    weighed(page);
    const errors = [];
    const failed = [];
    page.on('pageerror', (e) => errors.push(`uncaught: ${e.message.slice(0, 200)}`));
    page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text().slice(0, 240)); });
    page.on('response', (r) => { if (r.status() >= 400) failed.push(`${r.status()} ${r.request().method()} ${new URL(r.url()).pathname}`); });
    // A request the browser called off itself (a link's prefetch still in flight when the sweep moves on) failed
    // nothing; a refused connection, a name or certificate error is a failure
    page.on('requestfailed', (r) => {
      const why = r.failure()?.errorText ?? '';
      if (why !== 'net::ERR_ABORTED') failed.push(`failed ${r.method()} ${new URL(r.url()).pathname}: ${why}`);
    });
    if (PUBLIC) {
      for (const path of PUBLIC) pages.push(await visit(page, path, view, errors, failed));
      for (const opened of OPENED_ON_THE_SITE) if (PUBLIC.includes(opened.on)) pages.push(await visit(page, opened.on, view, errors, failed, opened));
      await context.close();
      continue;
    }
    if (view !== FAILING) for (const path of SIGNED_OUT) pages.push(await visit(page, path, view, errors, failed));
    await signIn(page);
    if (view === FAILING) {
      // What the page signing in led to still reads is not the next page's
      await page.goto('about:blank');
      await failReadings(context);
    }
    const visitWithTabs = async (path) => {
      pages.push(await visit(page, path, view, errors, failed));
      for (const tab of await tabsOf(page)) pages.push(await visit(page, tab, view, errors, failed));
    };
    for (const path of view === FAILING ? [NOT_THERE, ...WORKSPACE.filter((p) => p !== NOT_THERE)] : WORKSPACE) await visitWithTabs(path);
    await page.goto(`${BASE}/projects`, { waitUntil: 'networkidle' });
    const projects = (await linksMatching(page, /^\/projects\/[^/]+$/)).filter((p) => !ONLY || ONLY.includes(p.split('/')[2]));
    for (const project of view === FAILING ? projects.slice(0, 1) : projects) {
      for (const sub of PROJECT) await visitWithTabs(`${project}${sub}`);
      for (const [list, pattern] of DETAILS) {
        await page.goto(`${BASE}${project}${list}`, { waitUntil: 'networkidle' });
        const [first] = await linksMatching(page, pattern);
        if (first) pages.push(await visit(page, first, view, errors, failed));
      }
    }
    if (projects[0] && view !== FAILING) for (const opened of OPENED) pages.push(await visit(page, `${projects[0]}${opened.on}`, view, errors, failed, opened));
    // Leave no session behind: the dashboard's own sign-out revokes it on the server
    await page.evaluate(() => fetch('/api/auth/logout', { method: 'POST' }));
    await context.close();
  }
} catch (err) {
  console.error(`The sweep could not run: ${err instanceof Error ? err.message : String(err)}`);
  exit = 2;
} finally {
  await browser.close();
}

// Two different pages with one title cannot be told apart in a tab, the history or a screen reader's list. A page is
// where a visit ended: an address that redirects is the page it leads to, and so is what a press on a link opened.
const byTitle = new Map();
const landed = (p) => p.at ?? p.path;
for (const p of pages) byTitle.set(`${p.view} ${p.title}`, [...(byTitle.get(`${p.view} ${p.title}`) ?? []), landed(p)]);
for (const p of pages) {
  const same = byTitle.get(`${p.view} ${p.title}`).filter((other) => other !== landed(p));
  p.sharesTitleWith = [...new Set(same)];
  // A tab with no name shows an address
  p.untitled = !/\S/.test(p.title);
}
const problems = pages.filter((p) => p.axe.length > 0 || p.overflow > 0 || p.outOfLine.length > 0 || p.offeredTwice.length > 0 || p.wide.length > 0 || p.consoleErrors.length > 0 || p.failedRequests.length > 0 || p.sharesTitleWith.length > 0 || p.untitled || p.mayBeRewritten || p.silent.length > 0 || p.late.length > 0 || p.uncompressed.length > 0 || p.unseen.length > 0);
writeFileSync(join(OUT, 'report.json'), `${JSON.stringify({ url: BASE, views: VIEWS.map((v) => v.name), pages }, null, 1)}\n`);
for (const p of problems) {
  const said = [
    ...p.axe.map((v) => `axe ${v.impact} ${v.id} (${v.nodes}): ${v.help}`),
    ...(p.overflow > 0 ? [`scrolls sideways by ${p.overflow}px`] : []),
    ...p.offeredTwice.map((what) => `offers the same thing twice: ${what}`),
    ...p.outOfLine.map((what) => `starts left of the page's title: ${what}`),
    ...p.wide.map(({ from, to, by }) => `scrolls sideways ${from === to ? `at ${from}px` : `from ${from}px to ${to}px`}, by up to ${by}px`),
    ...p.silent.map((r) => `the server failed what it reads, and it does not say so: ${r}`),
    ...(p.untitled ? ['the page has no title: its tab shows an address'] : []),
    ...(p.mayBeRewritten ? [`may be rewritten on its way: its Cache-Control ("${p.caching}") does not say no-transform`] : []),
    ...(p.sharesTitleWith.length > 0 ? [`title "${p.title}" is also the title of ${p.sharesTitleWith.slice(0, 3).join(', ')}${p.sharesTitleWith.length > 3 ? ', …' : ''}`] : []),
    ...p.uncompressed.map((what) => `sent uncompressed, ${what}`),
    ...p.unseen.map((what) => `fetches a picture it does not show: ${what}`),
    ...p.late.map((src) => `a picture in the first screen is asked for late (loading="lazy"): ${src}`),
    ...p.consoleErrors.map((e) => `console: ${e}`),
    ...p.failedRequests.map((r) => `request: ${r}`),
  ];
  console.log(`${p.path}${p.opened ? ` with ${p.opened}` : ''} @${p.view}\n  ${said.join('\n  ')}`);
}
console.log(`${pages.length} page views, ${problems.length} with a problem; report and screenshots in ${OUT}`);
if (exit === 0 && problems.length > 0) exit = 1;
process.exit(exit);
