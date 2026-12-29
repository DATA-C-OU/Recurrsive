/**
 * What this process says to itself: a request that the server makes of its
 * own routes carries it, and nothing outside can. An agent's pass is good for
 * what the server does for it, and not for the API behind that.
 */

import { randomBytes } from 'node:crypto';
import { PRODUCT } from '#core';

const MARK = randomBytes(32).toString('hex');

const HEADER = `x-${PRODUCT.id}-within`;

/** The header a request from within carries. */
export const FROM_WITHIN = { [HEADER]: MARK } as const;

export const isFromWithin = (headers: Readonly<Record<string, string | string[] | undefined>>): boolean => headers[HEADER] === MARK;
