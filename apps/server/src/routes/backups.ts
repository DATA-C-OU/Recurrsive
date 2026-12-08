/**
 * @module @recurrsive/server/routes/backups
 *
 * Backups of the server's state, taken while it runs (see ../backup.ts).
 *
 * - GET  /api/v1/backups   the backups kept, newest first, and the settings in force (admin)
 * - POST /api/v1/backups   take one now (admin)
 *
 * A backup stays on the server's disk: nothing here sends it anywhere.
 *
 * @packageDocumentation
 */

import type { FastifyInstance } from 'fastify';
import { authMiddleware } from '../middleware/auth.js';
import { sendInternalError } from '../middleware/error-handler.js';
import { BackupInProgressError, backupEveryHours, backupRoot, backupsKept, listBackups, takeBackup } from '../backup.js';

export async function registerBackupRoutes(app: FastifyInstance): Promise<void> {
  app.get('/api/v1/backups', { preHandler: [authMiddleware] }, async (request, reply) => {
    try {
      const backups = await listBackups();
      return reply.send({ data: backups, total: backups.length, directory: backupRoot(), keep: backupsKept(), every_hours: backupEveryHours() });
    } catch (err) {
      return sendInternalError(request, reply, err, 'Failed to list the backups');
    }
  });

  app.post('/api/v1/backups', { preHandler: [authMiddleware] }, async (request, reply) => {
    try {
      return reply.status(201).send({ data: await takeBackup() });
    } catch (err) {
      if (err instanceof BackupInProgressError) return reply.status(409).send({ error: 'Conflict', message: err.message, code: 'BACKUP_IN_PROGRESS' });
      return sendInternalError(request, reply, err, 'Failed to take the backup');
    }
  });
}
