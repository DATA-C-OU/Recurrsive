/**
 * @module @recurrsive/cli/commands/login
 *
 * `recurrsive login` / `logout` / `whoami` — server authentication.
 *
 * - `login` posts the credentials to `POST /api/v1/auth/login`, takes the
 *   session token from the `{ data: { token, user } }` response and stores it
 *   with the server URL in `~/.recurrsive/config` (mode 0600).
 * - `logout` revokes the session with `POST /api/v1/auth/logout` and only then
 *   deletes the saved token.
 * - `whoami` shows the identity the server sees (`GET /api/v1/auth/me`).
 *
 * @packageDocumentation
 */

import { createInterface } from 'node:readline';
import type { Command } from 'commander';
import {
  apiGet,
  apiPost,
  ApiError,
  ApiConnectionError,
  readUserConfig,
  writeUserConfig,
  resolveServerUrl,
  resolveAuth,
  userConfigPath,
  normalizeServerUrl,
  DEFAULT_SERVER_URL,
} from '../config.js';
import { reportApiError } from '../api-errors.js';
import { header, success, error, info, warning, bold, cyan, dim } from '../output/terminal.js';

// ---------------------------------------------------------------------------
// Input helpers
// ---------------------------------------------------------------------------

/** Prompt for a line of input; hides typed characters when `hidden` and stdin is a TTY. */
function prompt(question: string, hidden = false): Promise<string> {
  return new Promise((resolve) => {
    if (hidden && process.stdin.isTTY) {
      process.stdout.write(question);
      let input = '';
      process.stdin.setRawMode(true);
      process.stdin.resume();
      process.stdin.setEncoding('utf-8');
      const onData = (ch: string): void => {
        if (ch === '\n' || ch === '\r' || ch === '\u0004') {
          process.stdin.setRawMode(false);
          process.stdin.pause();
          process.stdin.removeListener('data', onData);
          process.stdout.write('\n');
          resolve(input);
        } else if (ch === '\u007F' || ch === '\b') {
          if (input.length > 0) {
            input = input.slice(0, -1);
            process.stdout.write('\b \b');
          }
        } else if (ch === '\u0003') {
          process.stdin.setRawMode(false);
          process.exit(130);
        } else {
          input += ch;
          process.stdout.write('*');
        }
      };
      process.stdin.on('data', onData);
      return;
    }
    const rl = createInterface({ input: process.stdin, output: process.stdout });
    rl.question(question, (answer) => {
      rl.close();
      resolve(answer);
    });
  });
}

/** Read all of stdin (for `--password-stdin`), without the trailing newline. */
async function readStdin(): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const chunk of process.stdin) chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk)));
  return Buffer.concat(chunks).toString('utf-8').replace(/\r?\n$/, '');
}

// ---------------------------------------------------------------------------
// Response shapes (data inside the { data } envelope)
// ---------------------------------------------------------------------------

interface LoginData {
  token: string;
  user: { id: string; username: string; role: string; displayName?: string };
}

interface MeData {
  id: string;
  username: string;
  role: string;
  authMethod?: string;
  displayName?: string;
  email?: string;
}

// ---------------------------------------------------------------------------
// Command registration
// ---------------------------------------------------------------------------

/** Register the `login`, `logout` and `whoami` commands. */
export function registerLoginCommand(program: Command): void {
  // ── login ────────────────────────────────────────────────────────────
  program
    .command('login')
    .description('Sign in to a Recurrsive server and save the session token')
    .option('-u, --username <username>', 'Username')
    .option('--password-stdin', 'Read the password from stdin (for scripts)')
    .option('-s, --server <url>', 'Server URL (default: RECURRSIVE_API_URL, the saved server, or http://localhost:3000)')
    .action(async (opts: { username?: string; passwordStdin?: boolean; server?: string }) => {
      const server = resolveServerUrl(opts.server);
      header('Login');
      info(`Server: ${cyan(server)}`);

      const username = (opts.username ?? (await prompt(`  ${bold('Username')}: `))).trim();
      const password = opts.passwordStdin ? await readStdin() : await prompt(`  ${bold('Password')}: `, true);
      if (!username || !password) {
        error('Username and password are required.');
        process.exitCode = 1;
        return;
      }

      let data: LoginData;
      try {
        data = await apiPost<LoginData>('/api/v1/auth/login', { username, password }, { server, auth: false });
      } catch (err) {
        if (err instanceof ApiError && err.status === 401) {
          error(`Login failed (HTTP 401): ${err.serverMessage || 'invalid credentials'}`);
          process.exitCode = 1;
        } else {
          reportApiError('Login failed', err);
        }
        return;
      }
      if (!data || typeof data.token !== 'string' || !data.token) {
        error('Login failed: the server response did not contain a token.');
        process.exitCode = 1;
        return;
      }

      const config = readUserConfig();
      writeUserConfig({ ...config, server, token: data.token, username: data.user?.username ?? username });

      success(`Logged in as ${bold(data.user?.username ?? username)}${data.user?.role ? ` (${data.user.role})` : ''}`);
      console.log(dim(`  Token saved to ${userConfigPath()} (mode 0600)`));
      if (process.env['RECURRSIVE_API_KEY']) {
        warning('RECURRSIVE_API_KEY is set and takes precedence over the saved token.');
      }
    });

  // ── logout ───────────────────────────────────────────────────────────
  program
    .command('logout')
    .description('Revoke the saved session on the server and delete the token')
    .option('--force', 'Delete the saved token even if the server cannot be reached to revoke it')
    .action(async (opts: { force?: boolean }) => {
      header('Logout');
      const config = readUserConfig();
      if (typeof config.token !== 'string' || !config.token) {
        info('Not logged in: no saved token.');
        return;
      }
      const server = normalizeServerUrl(typeof config.server === 'string' ? config.server : DEFAULT_SERVER_URL);

      let revoked = false;
      try {
        await apiPost('/api/v1/auth/logout', undefined, { server, token: config.token });
        revoked = true;
      } catch (err) {
        if (err instanceof ApiError && err.status === 401) {
          info('The session had already expired or been revoked on the server.');
        } else if (err instanceof ApiConnectionError && !opts.force) {
          error(`Could not revoke the session: ${err.message}`);
          info('The token was kept so you can retry. Use `recurrsive logout --force` to delete it without revoking.');
          process.exitCode = 1;
          return;
        } else if (!opts.force) {
          reportApiError('Could not revoke the session (token kept; retry or use --force)', err);
          return;
        } else {
          warning('The session could not be revoked on the server; it stays valid until it expires.');
        }
      }

      const { token: _token, ...rest } = config;
      writeUserConfig(rest);
      success(revoked ? `Session revoked on ${server}; token deleted.` : 'Token deleted.');
    });

  // ── whoami ───────────────────────────────────────────────────────────
  program
    .command('whoami')
    .description('Show the user the server authenticates you as')
    .option('-s, --server <url>', 'Server URL')
    .option('--json', 'Output as JSON')
    .action(async (opts: { server?: string; json?: boolean }) => {
      const server = resolveServerUrl(opts.server);
      const auth = resolveAuth(server);
      if (auth.source === 'none') {
        error(`Not logged in to ${server}. Run \`recurrsive login\` or set RECURRSIVE_API_KEY.`);
        process.exitCode = 1;
        return;
      }
      let me: MeData;
      try {
        me = await apiGet<MeData>('/api/v1/auth/me', { server });
      } catch (err) {
        reportApiError('Could not verify credentials', err);
        return;
      }
      if (opts.json) {
        console.log(JSON.stringify({ ...me, server, credentials: auth.source }, null, 2));
        return;
      }
      header('Current User');
      success(`Logged in as ${bold(me.username)}`);
      info(`Role:        ${me.role}`);
      if (me.displayName) info(`Name:        ${me.displayName}`);
      if (me.email) info(`Email:       ${me.email}`);
      if (me.authMethod) info(`Auth method: ${me.authMethod}`);
      info(`Server:      ${server}`);
      info(`Credentials: ${auth.source === 'login' ? `saved token (${userConfigPath()})` : auth.source}`);
    });
}
