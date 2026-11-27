/**
 * @module @recurrsive/cli/commands/secrets
 *
 * `recurrsive secrets` — secret metadata, rotation and audit log (admin role).
 *
 * Server endpoints:
 * - `GET  /api/v1/secrets`               — list (values are never returned)
 * - `POST /api/v1/secrets/{id}/rotate`   — rotate (optionally with a new value)
 * - `GET  /api/v1/secrets/audit/log`     — recent access/rotation events
 *
 * @packageDocumentation
 */

import type { Command } from 'commander';
import { apiGet, apiPost } from '../config.js';
import { reportApiError } from '../api-errors.js';
import { header, info, success, error, bold, cyan, dim, green, red, magenta, table } from '../output/terminal.js';

/** Secret metadata as returned by the server. */
interface SecretEntry {
  id: string;
  key: string;
  description: string;
  backend: string;
  version: number;
  tags: string[];
  createdBy: string;
  lastRotated: string | null;
  rotationIntervalDays: number;
  expiresAt: string | null;
  createdAt: string;
  updatedAt: string;
}

/** Secret audit entry as returned by the server. */
interface SecretAuditEntry {
  id: string;
  secretId: string;
  secretKey: string;
  action: 'created' | 'read' | 'updated' | 'rotated' | 'deleted';
  actor: string;
  timestamp: string;
  metadata: Record<string, string>;
}

function actionBadge(action: string): string {
  switch (action) {
    case 'rotated': return magenta('ROTATED');
    case 'created': return green('CREATED');
    case 'deleted': return red('DELETED');
    default: return dim(action.toUpperCase());
  }
}

/** Days since the last rotation (or creation), from the server's timestamps. */
function daysSince(iso: string): number {
  return Math.floor((Date.now() - new Date(iso).getTime()) / 86_400_000);
}

function rotationStatus(s: SecretEntry): string {
  if (s.rotationIntervalDays <= 0) return dim('manual');
  const age = daysSince(s.lastRotated ?? s.createdAt);
  return age >= s.rotationIntervalDays
    ? red(`due (${age}d / ${s.rotationIntervalDays}d)`)
    : green(`${age}d / ${s.rotationIntervalDays}d`);
}

async function readStdin(): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const chunk of process.stdin) chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk)));
  return Buffer.concat(chunks).toString('utf-8').replace(/\r?\n$/, '');
}

/** Register the `secrets` command on the Commander program. */
export function registerSecretsCommand(program: Command): void {
  const secrets = program
    .command('secrets')
    .description('Secret metadata, rotation and audit log (admin role)');

  // ── secrets list ─────────────────────────────────────────────────────
  secrets
    .command('list')
    .description('List secrets (metadata only — values are never returned)')
    .option('--json', 'Output as JSON')
    .action(async (opts: { json?: boolean }) => {
      let data: SecretEntry[];
      try {
        data = await apiGet<SecretEntry[]>('/api/v1/secrets');
      } catch (err) {
        reportApiError('Could not list secrets', err);
        return;
      }

      if (opts.json) {
        console.log(JSON.stringify(data, null, 2));
        return;
      }

      header('Secrets');
      if (data.length === 0) {
        info('No secrets stored on the server.');
        return;
      }
      const rows = data.map((s) => [
        bold(s.key),
        dim(s.id.slice(0, 8)),
        cyan(s.backend),
        `v${s.version}`,
        s.lastRotated ? dim(s.lastRotated) : dim('never'),
        rotationStatus(s),
      ]);
      console.log(table(['Key', 'ID', 'Backend', 'Version', 'Last Rotated', 'Rotation'], rows));
      console.log('');
      info(dim(`${data.length} secret(s) · values are never displayed`));
    });

  // ── secrets rotate ───────────────────────────────────────────────────
  secrets
    .command('rotate <idOrKey>')
    .description('Rotate a secret (by ID, ID prefix or key name)')
    .option('--value-stdin', 'Read the new secret value from stdin; without it only the version is bumped')
    .option('--json', 'Output as JSON')
    .action(async (idOrKey: string, opts: { valueStdin?: boolean; json?: boolean }) => {
      let list: SecretEntry[];
      try {
        list = await apiGet<SecretEntry[]>('/api/v1/secrets');
      } catch (err) {
        reportApiError('Could not look up the secret', err);
        return;
      }
      const matches = list.filter((s) => s.id === idOrKey || s.key === idOrKey || s.id.startsWith(idOrKey));
      if (matches.length !== 1) {
        error(matches.length === 0
          ? `No secret matches "${idOrKey}".`
          : `"${idOrKey}" matches ${matches.length} secrets; use the full ID.`);
        process.exitCode = 1;
        return;
      }
      const target = matches[0]!;

      const body: { newValue?: string } = {};
      if (opts.valueStdin) {
        const value = await readStdin();
        if (!value) {
          error('No value received on stdin.');
          process.exitCode = 1;
          return;
        }
        body.newValue = value;
      }

      let rotated: SecretEntry;
      try {
        rotated = await apiPost<SecretEntry>(`/api/v1/secrets/${encodeURIComponent(target.id)}/rotate`, body);
      } catch (err) {
        reportApiError(`Could not rotate ${target.key}`, err);
        return;
      }

      if (opts.json) {
        console.log(JSON.stringify(rotated, null, 2));
        return;
      }
      header('Secret Rotation');
      success(`Rotated ${bold(rotated.key)}: v${target.version} → v${rotated.version}`);
      info(`Rotated at: ${dim(rotated.lastRotated ?? rotated.updatedAt)}`);
      if (!body.newValue) info(dim('No new value was supplied; the stored value is unchanged (version bump only).'));
    });

  // ── secrets audit-log ────────────────────────────────────────────────
  secrets
    .command('audit-log')
    .description('Show recent secret access and rotation events')
    .option('--json', 'Output as JSON')
    .option('--limit <n>', 'Number of events to show', '20')
    .action(async (opts: { json?: boolean; limit: string }) => {
      const limit = Math.max(1, parseInt(opts.limit, 10) || 20);
      let entries: SecretAuditEntry[];
      try {
        entries = await apiGet<SecretAuditEntry[]>('/api/v1/secrets/audit/log');
      } catch (err) {
        reportApiError('Could not load the secret audit log', err);
        return;
      }
      const shown = entries.slice(0, limit);

      if (opts.json) {
        console.log(JSON.stringify(shown, null, 2));
        return;
      }
      header('Secret Audit Log');
      if (shown.length === 0) {
        info('No secret events recorded.');
        return;
      }
      const rows = shown.map((e) => [dim(e.timestamp), bold(e.secretKey), actionBadge(e.action), cyan(e.actor)]);
      console.log(table(['Timestamp', 'Key', 'Action', 'Actor'], rows));
      console.log('');
      info(dim(`Showing ${shown.length} of ${entries.length} event(s)`));
    });
}
