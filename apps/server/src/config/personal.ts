/** Whether this server is one person's, on the computer their code is on (personal.ts says what that changes). */

import { PRODUCT } from '#core';

export const PERSONAL = PRODUCT.setting('PERSONAL');

export const isPersonal = (env: NodeJS.ProcessEnv = process.env): boolean => env[PRODUCT.setting('PERSONAL')] === '1';
