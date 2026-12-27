/**
 * Where this website lives. The one place its address is written: the
 * sitemap, the robots file, each page's canonical link and the social
 * preview all read it, and `www.` is sent here (next.config.ts).
 */

/** The site's host. */
export const SITE_HOST = 'recurrsive.com';

/** The site's address, no trailing slash. */
export const SITE_URL = `https://${SITE_HOST}`;

/** Where its source is. */
export const REPOSITORY = 'https://github.com/DATA-C-OU/Recurrsive';

/** What the product promises, in one line; the README and the command line say the same (docs/BRAND.md). */
export const PROMISE = 'What to fix first in your code, and a check that the fix landed';

/** The commands that build the CLI from its source, wherever a page gives them. */
export const INSTALL = `git clone ${REPOSITORY}.git
cd Recurrsive
corepack enable
pnpm install --frozen-lockfile
pnpm build
alias recurrsive="node $PWD/apps/cli/dist/bin.js"`;
