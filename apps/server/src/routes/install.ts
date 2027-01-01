/**
 * @module server/routes/install
 *
 * The command line that matches this server, for whoever runs one line:
 *
 * - GET /install.sh      the installer for Linux and macOS (`curl -fsSL <address>/install.sh | sh`)
 * - GET /install.ps1     the installer for Windows (`irm <address>/install.ps1 | iex`)
 * - GET /install/:file   the archive the two fetch, by the name of what it holds
 *
 * Nobody signs in for them: it is the open-source program, the same for
 * everyone, and says nothing of this server but its address.
 */

import { createReadStream } from 'node:fs';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { archiveIn, installer, INSTALL_DIR, type Archive, type Installer } from '../command-line.js';
import { addressAsked, publicAddress } from '../public-address.js';

/** An installer as it is read: by a shell, and by a person in a browser before it. It names the archive of this very build, so it is asked for each time. */
function give(which: Installer, archive: Archive | null, request: FastifyRequest, reply: FastifyReply) {
  return reply
    .header('Content-Type', 'text/plain; charset=utf-8')
    .header('Cache-Control', 'no-cache, no-transform')
    .send(installer(which, addressAsked(request) ?? publicAddress(request), archive));
}

/** @param dir - Where the archive is (the tests give one of their own). */
export async function registerInstallRoutes(app: FastifyInstance, dir = INSTALL_DIR): Promise<void> {
  const archive = archiveIn(dir);

  app.get('/install.sh', async (request, reply) => give('install.sh', archive, request, reply));
  app.get('/install.ps1', async (request, reply) => give('install.ps1', archive, request, reply));

  app.get<{ Params: { file: string } }>('/install/:file', async (request, reply) => {
    if (!archive || request.params.file !== archive.file) {
      return reply.status(404).send({ error: 'Not Found', message: 'This server gives another version of the command line: run its installer again.' });
    }
    return reply
      .header('Content-Type', 'application/gzip')
      .header('Content-Length', archive.bytes)
      .header('Cache-Control', 'public, max-age=31536000, immutable, no-transform')
      .send(createReadStream(`${dir}/archive/${archive.file}`));
  });
}
