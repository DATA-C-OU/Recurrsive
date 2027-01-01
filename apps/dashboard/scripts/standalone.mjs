#!/usr/bin/env node
/**
 * After `next build`: what the standalone server (`.next/standalone`) serves
 * besides its pages is put where it looks for it, which Next.js leaves to
 * whoever deploys it. The dashboard then runs from that folder alone.
 */
import { cpSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const APP = join(dirname(fileURLToPath(import.meta.url)), '..');
const ALONE = join(APP, '.next', 'standalone', 'apps', 'dashboard');

cpSync(join(APP, '.next', 'static'), join(ALONE, '.next', 'static'), { recursive: true });
if (existsSync(join(APP, 'public'))) cpSync(join(APP, 'public'), join(ALONE, 'public'), { recursive: true });
