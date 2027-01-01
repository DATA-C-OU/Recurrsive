/**
 * The command line a server hands out: the one archive that matches it
 * (`scripts/packages.mjs bundle`, made with the server's image) and the two
 * installers that fetch it (install/install.sh, install/install.ps1), each
 * told here what it is to fetch and from where. A person runs one line with
 * the address they already know, and has the version their server runs, with
 * nothing to build and no registry to ask.
 */

import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { PRODUCT } from '#core';

/** Where the installers are, and the archive in a folder beside them: in the image, and in a checkout once it was made there. */
export const INSTALL_DIR = fileURLToPath(new URL('../install/', import.meta.url));

/** The note beside an archive: what it holds, how large it is, the oldest Node.js it runs on, and the command's program in it. */
export interface Archive { file: string; bytes: number; sha256: string; version: string; commit: string | null; needs: string; bin: string }

/** The archive this server gives; null where none was made, as for a server started from its source. */
export function archiveIn(dir: string): Archive | null {
  const note = `${dir}/archive/archive.json`;
  return existsSync(note) ? (JSON.parse(readFileSync(note, 'utf8')) as Archive) : null;
}

export type Installer = 'install.sh' | 'install.ps1';

/** The installers as they are written, read once as the server starts. */
const WRITTEN: Readonly<Record<Installer, string>> = {
  'install.sh': readFileSync(`${INSTALL_DIR}install.sh`, 'utf8'),
  'install.ps1': readFileSync(`${INSTALL_DIR}install.ps1`, 'utf8'),
};

/** An address as it may stand in a program: a scheme, a host and a port, and nothing that means something to a shell. */
const PLAIN_ADDRESS = /^https?:\/\/[A-Za-z0-9.-]+(?::\d+)?$|^https?:\/\/\[[0-9a-fA-F:.]+\](?::\d+)?$/;

/** What an installer says and does where this server has no archive to give. */
const NOTHING_TO_GIVE: Readonly<Record<Installer, (why: string) => string>> = {
  'install.sh': (why) => `echo '${why}' >&2\nexit 1\n`,
  'install.ps1': (why) => `throw '${why}'\n`,
};

/**
 * An installer with everything it needs to know written in it.
 *
 * @param address - Where it was asked for, which is where it fetches the
 *   archive from: the dashboard's address when it was asked there.
 */
export function installer(which: Installer, address: string, archive: Archive | null): string {
  if (!archive) return NOTHING_TO_GIVE[which](`This server runs from its source and has no ${PRODUCT.command} to hand out. In its checkout: node scripts/packages.mjs bundle apps/server/install/archive`);
  if (!PLAIN_ADDRESS.test(address)) return NOTHING_TO_GIVE[which]('This server was asked at an address it cannot put in a program.');
  const told: Readonly<Record<string, string>> = {
    name: PRODUCT.name, command: PRODUCT.command, folder: PRODUCT.folder, address,
    archive: archive.file, sha256: archive.sha256, needs: archive.needs, bin: archive.bin,
    release: archive.commit ? `${archive.version} (${archive.commit.slice(0, 7)})` : archive.version,
    // The Node.js it was built and runs with here
    node: process.versions.node,
  };
  return WRITTEN[which].replace(/@([a-z0-9]+)@/g, (whole, key: string) => told[key] ?? whole);
}
