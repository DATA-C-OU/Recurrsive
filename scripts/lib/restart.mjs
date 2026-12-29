/**
 * The server restarted under open pages, as an upgrade does, in a real
 * browser: a page that was open keeps what it shows and says why nothing
 * answers; one gone to meanwhile waits; one opened meanwhile opens by itself
 * once the server is back, with the same session. Nothing is pressed.
 */

import { mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';

const { chromium } = createRequire(import.meta.url)('playwright');

/** How long after the server answers a page may take to go on: the longest wait between two questions, and its own readings. */
const BACK_WITHIN_MS = 20_000;

/** @returns What went wrong, a sentence each. */
export async function restartUnderneath({ urls, account, restartServer }, { out, executablePath }) {
  mkdirSync(out, { recursive: true });
  const browser = await chromium.launch(executablePath ? { executablePath, args: ['--no-sandbox'] } : {});
  const problems = [];
  const hold = async (what, locator, timeout = BACK_WITHIN_MS) => {
    await locator.first().waitFor({ timeout }).catch(() => problems.push(`${what}, and it did not`));
  };
  try {
    const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const open = await context.newPage();
    await open.goto(`${urls.dashboard}/login`, { waitUntil: 'networkidle' });
    await open.fill('#login-username', account.username);
    await open.fill('#login-password', account.password);
    await open.click('button[type=submit]');
    await open.waitForURL((u) => !u.pathname.startsWith('/login'));
    const project = `${urls.dashboard}/projects/sample-app`;
    await open.goto(`${project}/opportunities`, { waitUntil: 'networkidle' });
    const wide = await context.newPage();
    await wide.setViewportSize({ width: 1280, height: 800 });
    await wide.goto(`${project}/opportunities`, { waitUntil: 'networkidle' });
    const late = await context.newPage();

    await restartServer(async () => {
      await hold('An open page says the server is not answering', open.getByTestId('away'));
      await hold('An open page keeps what it shows', open.getByRole('link', { name: 'SQL built from request input' }), 1_000);
      await wide.getByRole('link', { name: 'Findings', exact: true }).first().click();
      await hold('A page gone to meanwhile waits for the server', wide.getByText('Waiting for the server…'));
      await late.goto(`${project}/health`);
      await hold('A page opened meanwhile says the server is not answering', late.getByRole('heading', { name: 'The server is not answering' }));
      for (const [name, page] of Object.entries({ open, wide, late })) await page.screenshot({ path: join(out, `away-${name}.png`) });
    });

    await hold('The page gone to meanwhile is read once the server is back', wide.getByRole('link', { name: /\.ts/ }));
    await hold('The page opened meanwhile opens once the server is back', late.getByRole('heading', { name: 'Health', exact: true }));
    if (new URL(late.url()).pathname !== '/projects/sample-app/health') problems.push(`The page opened meanwhile ended at ${new URL(late.url()).pathname}`);
    await open.getByTestId('away').waitFor({ state: 'detached', timeout: BACK_WITHIN_MS }).catch(() => problems.push('An open page still says the server is away'));
    for (const [name, page] of Object.entries({ open, wide, late })) await page.screenshot({ path: join(out, `back-${name}.png`) });
    await open.evaluate(() => fetch('/api/auth/logout', { method: 'POST' }));
  } finally {
    await browser.close();
  }
  return problems;
}
