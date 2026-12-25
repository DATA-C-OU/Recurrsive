/**
 * The settings of `.env` at the repository's root, for a server run from a
 * checkout (`pnpm dev`, `pnpm start`). What the environment says already
 * stands, and with no `.env` everything has its default. The images run
 * `dist/bin.js` alone: their settings are the service's environment.
 */

import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const file = fileURLToPath(new URL('../../../.env', import.meta.url));
if (existsSync(file)) process.loadEnvFile(file);
