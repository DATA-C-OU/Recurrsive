#!/usr/bin/env node
/**
 * The pictures of the product on the site, taken of the product: started from
 * its builds, with the example project of results.mjs analyzed in it, in both
 * themes.
 *
 *   pnpm build && node apps/website/scripts/screens.mjs
 *
 * Needs git, the network and a browser (SCREENS_EXECUTABLE names one to use
 * instead of Playwright's own). Writes public/product/<name>-<window>-<theme>.webp
 * and src/data/screens.json, what the site is told of them.
 */

import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { startStack } from '../../../scripts/lib/stack.mjs';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const SITE = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const { example: { project } } = JSON.parse(readFileSync(join(SITE, 'src/data/results.json'), 'utf8'));
/** The windows a page is taken in: a desk's, and a phone's for whoever reads the site on one. */
const WINDOWS = { wide: { width: 1440, height: 900 }, phone: { width: 390, height: 780, isMobile: true } };

/**
 * Each picture: the page it is of, under the project's, and words that say it
 * is there. `part` takes one part of the page, whole, instead of the window (a
 * window can have its own, where a whole page says too little at a phone's
 * size); `points` are places in it that the site speaks of,
 * each found as a person finds it, so that a number stands where the thing is.
 */
const PICTURES = [
  { name: 'overview', path: '', ready: 'Why first' },
  {
    name: 'opportunity', path: '/opportunities/first', ready: 'What it rests on', part: 'main', windows: { wide: { width: 1280, height: 900 }, phone: WINDOWS.phone },
    points: ['What is wrong, and where', 'How to fix it', 'Effort', 'Confidence', 'Impact', 'How a fix is verified', 'Risk of the change'],
  },
  { name: 'map', path: '/system-map', ready: 'Tests and scripts are not counted', windows: { wide: { width: 1440, height: 640 }, phone: { width: 800, height: 900, part: 'section:has(h2:text-is("How the parts depend on each other"))' } } },
];

/** A PNG as WebP, by the browser itself: no other tool draws or converts. */
const asWebp = (page, png) => page.evaluate(async (data) => {
  const image = new Image();
  image.src = `data:image/png;base64,${data}`;
  await image.decode();
  const canvas = document.createElement('canvas');
  [canvas.width, canvas.height] = [image.width, image.height];
  canvas.getContext('2d').drawImage(image, 0, 0);
  return canvas.toDataURL('image/webp', 0.86).split(',')[1];
}, png.toString('base64'));

const stack = await startStack({
  first: 3820,
  website: false,
  // By its address, as a person adds a project: its latest commit is the one the example is of
  prepare: () => {
    const latest = execFileSync('git', ['ls-remote', project.repository, 'HEAD'], { encoding: 'utf8' }).slice(0, 40);
    if (latest !== project.commit) throw new Error(`${project.name} has moved on to ${latest}: take the example of it in results.mjs too`);
    return { gitUrl: project.repository };
  },
});
const browser = await chromium.launch(process.env.SCREENS_EXECUTABLE ? { executablePath: process.env.SCREENS_EXECUTABLE, args: ['--no-sandbox'] } : {});
try {
  const slug = (await stack.call('GET', '/api/v1/projects')).data[0].slug;
  const first = (await stack.call('GET', `/api/v1/opportunities?project=${slug}`)).data[0].id;
  mkdirSync(join(SITE, 'public/product'), { recursive: true });
  /** What the site is told of each picture: how large it is, and where in it the things it speaks of are, in hundredths. */
  const taken = {};
  /** The dashboard's menu as the pictures show it: once it says something else, they are of a product that is no more (pictures.test.ts). */
  let menu;
  for (const theme of ['light', 'dark']) {
    for (const [kind, size] of Object.entries(WINDOWS)) {
      const { isMobile = false } = size;
      const context = await browser.newContext({ viewport: size, deviceScaleFactor: 2, isMobile, hasTouch: isMobile });
      await context.addInitScript((t) => localStorage.setItem('theme', t), theme);
      const page = await context.newPage();
      await page.goto(`${stack.urls.dashboard}/login`, { waitUntil: 'networkidle' });
      await page.fill('#login-username', stack.account.username);
      await page.fill('#login-password', stack.account.password);
      await page.click('button[type=submit]');
      await page.waitForURL((u) => !u.pathname.startsWith('/login'));
      for (const { name, path, ready, points, windows = WINDOWS, ...picture } of PICTURES) {
        const window = windows[kind];
        const part = window.part ?? picture.part;
        await page.setViewportSize({ width: window.width, height: window.height });
        await page.goto(`${stack.urls.dashboard}/projects/${slug}${path.replace(/first$/, first)}`, { waitUntil: 'networkidle' });
        await page.getByText(ready).first().waitFor();
        await page.waitForTimeout(500);
        menu ??= (await page.getByRole('navigation', { name: 'Pages' }).innerText()).split('\n').filter((line) => line.trim() !== '' && !/^[\d,]+$/.test(line));
        const of = part ? await page.locator(part).first().boundingBox() : { x: 0, y: 0, width: window.width, height: window.height };
        const png = await page.screenshot(part ? { clip: of, fullPage: true } : {});
        const webp = Buffer.from(await asWebp(await context.newPage(), png), 'base64');
        writeFileSync(join(SITE, `public/product/${name}-${kind}-${theme}.webp`), webp);
        const at = [];
        for (const words of points ?? []) {
          const box = await page.locator(part ?? 'body').getByText(words, { exact: true }).first().boundingBox();
          if (!box) throw new Error(`${name} shows no "${words}"`);
          at.push([(box.x - of.x) / of.width, (box.y + box.height / 2 - of.y) / of.height].map((share) => Math.round(share * 10_000) / 100));
        }
        (taken[name] ??= {})[kind] = { width: Math.round(of.width), height: Math.round(of.height), ...(points ? { points: at } : {}) };
        console.log(`${name}-${kind}-${theme}.webp: ${Math.round(webp.length / 1024)} kB`);
      }
      await context.close();
    }
  }
  writeFileSync(join(SITE, 'src/data/screens.json'), `${JSON.stringify({ menu, pictures: taken }, null, 1)}\n`);
} finally {
  await browser.close();
  stack.stop();
}
process.exit(0);
