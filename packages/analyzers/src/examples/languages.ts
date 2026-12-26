/** The languages the examples are written in, by the names they have there. */

import { posix } from 'node:path';
import { isConfiguration } from '@recurrsive/core';

const BY_EXTENSION: ReadonlyArray<readonly [RegExp, string]> = [
  [/^\.([cm]?[jt]sx?|vue|svelte|astro)$/, 'TypeScript'], [/^\.pyi?$/, 'Python'], [/^\.go$/, 'Go'],
];

/** The language of a file the examples have, by its extension: what is written in JavaScript reads as TypeScript does. */
export const languageOfPath = (path: string): string | undefined =>
  BY_EXTENSION.find(([extension]) => extension.test(posix.extname(path)))?.[1] ?? (isConfiguration(path) ? 'Configuration' : undefined);
