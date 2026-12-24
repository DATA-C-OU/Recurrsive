#!/usr/bin/env node
/**
 * The pictures of the product on the site, taken of the product: started from
 * its builds, with the example project of results.mjs analyzed in it, in both
 * themes.
 *
 *   pnpm build && node apps/website/scripts/screens.mjs
 *
 * Needs git, the network and a browser (SCREENS_EXECUTABLE names one to use
 * instead of Playwright's own). Writes public/product/<name>-<theme>.webp.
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
const SIZE = { width: 1440, height: 900 };

/** Each picture: the page it is of, under the project's. */
const PICTURES = [{ name: 'overview', path: '', ready: 'Why first' }];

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
  mkdirSync(join(SITE, 'public/product'), { recursive: true });
  for (const theme of ['light', 'dark']) {
    const context = await browser.newContext({ viewport: SIZE, deviceScaleFactor: 2 });
    await context.addInitScript((t) => localStorage.setItem('recurrsive-theme', t), theme);
    const page = await context.newPage();
    await page.goto(`${stack.urls.dashboard}/login`, { waitUntil: 'networkidle' });
    await page.fill('#login-username', stack.account.username);
    await page.fill('#login-password', stack.account.password);
    await page.click('button[type=submit]');
    await page.waitForURL((u) => !u.pathname.startsWith('/login'));
    for (const { name, path, ready } of PICTURES) {
      await page.goto(`${stack.urls.dashboard}/projects/${slug}${path}`, { waitUntil: 'networkidle' });
      await page.getByText(ready).first().waitFor();
      await page.waitForTimeout(500);
      const webp = Buffer.from(await asWebp(await context.newPage(), await page.screenshot()), 'base64');
      writeFileSync(join(SITE, `public/product/${name}-${theme}.webp`), webp);
      console.log(`${name}-${theme}.webp: ${Math.round(webp.length / 1024)} kB`);
    }
    await context.close();
  }
} finally {
  await browser.close();
  stack.stop();
}
process.exit(0);
