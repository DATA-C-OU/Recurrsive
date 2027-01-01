/**
 * What this website says in more than one place. Its address and where the
 * source is are the product's (packages/core/src/product.ts): the sitemap,
 * the robots file, each page's canonical link and the social preview read
 * them there, and `www.` is sent to the one address (next.config.ts).
 */

import { PRODUCT } from '@/lib/product';

/** What the product promises, in one line; the README and the command line say the same (docs/BRAND.md). */
export const PROMISE = 'What to fix first in your code, and a check that the fix landed';

/** What it does, in two sentences: under the promise on the home page, and what a search result or a shared link says of the site where a page says nothing of its own. */
export const DESCRIPTION =
  `${PRODUCT.name} reads a TypeScript, JavaScript, Python or Go repository and answers with a short ranked list. ` +
  'Each entry shows the code, says why it comes first and how to fix it, and the next analysis says whether the rule still finds it.';

/** The site's name with its promise: the home page's title, and that of any address no page answers for. */
export const NAME_AND_PROMISE = `${PRODUCT.name}: ${PROMISE[0]!.toLowerCase()}${PROMISE.slice(1)}`;

/** The line that installs the command line, wherever a page gives it: in a terminal of Linux or macOS, and in PowerShell on Windows. */
export const INSTALL = `curl -fsSL ${PRODUCT.site}/install.sh | sh`;
export const INSTALL_ON_WINDOWS = `irm ${PRODUCT.site}/install.ps1 | iex`;

/** The commands that build it from its source, for whoever would rather. */
export const BUILD = `git clone ${PRODUCT.source}.git
cd ${PRODUCT.checkout}
corepack enable
pnpm install --frozen-lockfile
pnpm build
alias ${PRODUCT.command}="node $PWD/apps/cli/dist/bin.js"`;
