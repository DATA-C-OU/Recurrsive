/** Where the product keeps what is one person's on their own computer, beside no project. */

import { homedir } from 'node:os';
import { join } from 'node:path';
import { PRODUCT } from '#core';

/** Their sign-in, the model they chose, and what `open` runs from (`CONFIG_DIR` overrides `~/<folder>`). */
export const userConfigDir = (): string => process.env[PRODUCT.setting('CONFIG_DIR')] ?? join(homedir(), PRODUCT.folder);
