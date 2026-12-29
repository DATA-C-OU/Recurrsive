/**
 * What this website says in more than one place. Its address and where the
 * source is are the product's (packages/core/src/product.ts): the sitemap,
 * the robots file, each page's canonical link and the social preview read
 * them there, and `www.` is sent to the one address (next.config.ts).
 */

import { PRODUCT } from '@/lib/product';

/** What the product promises, in one line; the README and the command line say the same (docs/BRAND.md). */
export const PROMISE = 'What to fix first in your code, and a check that the fix landed';

/** The commands that build the CLI from its source, wherever a page gives them. */
export const INSTALL = `git clone ${PRODUCT.source}.git
cd ${PRODUCT.checkout}
corepack enable
pnpm install --frozen-lockfile
pnpm build
alias ${PRODUCT.command}="node $PWD/apps/cli/dist/bin.js"`;
