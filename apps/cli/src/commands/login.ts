/**
 * @module cli/commands/login
 *
 * `login` / `logout` / `whoami` — server authentication.
 *
 * - `login` opens the dashboard, where the person signs in the way they
 *   always do (single sign-on too) and says yes; or takes a name and a
 *   password, where there is no browser. What it gets is saved with the server
 *   in `~/<folder>/config` (mode 0600), and lasts as long as it is used.
 * - `logout` ends that on the server and only then deletes what was saved.
 * - `whoami` shows the identity the server sees (`GET /api/v1/auth/me`).
 *
 * @packageDocumentation
 */

import { createInterface } from 'node:readline';
import type { Command } from 'commander';
import { apiGet, ApiError, keepLogin, resolveAuth, resolveServerUrl, savedLogin, sourceSaid, userConfigPath, type Login } from '../config.js';
import { reportApiError } from '../api-errors.js';
import { openInBrowser, SignInError, signInThroughBrowser, signInWithPassword, signOut } from '../sign-in.js';
import { header, success, error, info, warning, bold, cyan, dim } from '../output/terminal.js';
import { PRODUCT } from '#core';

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

interface MeData {
  id: string;
  username: string;
  role: string;
  authMethod?: string;
  displayName?: string;
  email?: string;
}

// ---------------------------------------------------------------------------
// The two ways to sign in
// ---------------------------------------------------------------------------

/** Asks in the browser. Null when the server has no dashboard to send anybody to. */
async function throughBrowser(server: string, open: boolean): Promise<Login | null> {
  // A browser on another computer cannot bring the answer here: the address it ends at can be pasted
  const lines = process.stdin.isTTY ? createInterface({ input: process.stdin, output: process.stdout }) : null;
  try {
    return await signInThroughBrowser(server, {
      onAddress: (address) => {
        info(open ? 'Opening your browser. If nothing opens, go to:' : 'Go to:');
        console.log(`\n  ${address}\n`);
        if (open) openInBrowser(address);
        if (lines) console.log(dim('  Is the browser on another computer? Paste the address it ends at here.'));
      },
      ...(lines ? { pasted: new Promise<string>((resolve) => { lines.once('line', (line) => resolve(line.trim())); }) } : {}),
    });
  } finally {
    lines?.close();
  }
}

/** Takes a name and a password. */
async function withPassword(server: string, opts: { username?: string; passwordStdin?: boolean }): Promise<Login> {
  const username = (opts.username ?? (await prompt(`  ${bold('Username')}: `))).trim();
  const password = opts.passwordStdin ? await readStdin() : await prompt(`  ${bold('Password')}: `, true);
  if (!username || !password) throw new SignInError('A username and a password are needed.');
  return signInWithPassword(server, username, password);
}

// ---------------------------------------------------------------------------
// Command registration
// ---------------------------------------------------------------------------

/** Register the `login`, `logout` and `whoami` commands. */
export function registerLoginCommand(program: Command): void {
  // ── login ────────────────────────────────────────────────────────────
  program
    .command('login')
    .description(`Sign in to your ${PRODUCT.name} server: in the browser, or with a name and a password`)
    .argument('[address]', `The address of your dashboard (default: ${PRODUCT.setting('API_URL')}, the server of the last sign-in, or http://localhost:3000)`)
    .option('-u, --username <username>', 'Sign in with a password instead of the browser, as this account')
    .option('--password-stdin', 'Read the password from stdin (for scripts)')
    .option('--no-browser', 'Show the address to open, and open nothing')
    .action(async (address: string | undefined, opts: { username?: string; passwordStdin?: boolean; browser: boolean }) => {
      const server = resolveServerUrl(address);
      header('Login');
      info(`Server: ${cyan(server)}`);
      try {
        const login = (opts.username || opts.passwordStdin ? null : await throughBrowser(server, opts.browser)) ?? await withPassword(server, opts);
        const me = await apiGet<MeData>('/api/v1/auth/me', { server, token: login.token });
        keepLogin(login, me.username);
        success(`Signed in as ${bold(me.username)} (${me.role})`);
        console.log(dim(`  Kept in ${userConfigPath()} (mode 0600)${login.refresh ? '; it lasts as long as you use it, 90 days after the last time' : ', for an hour'}`));
      } catch (err) {
        if (err instanceof SignInError) {
          error(err.message);
          process.exitCode = 1;
        } else {
          reportApiError('Not signed in', err);
        }
        return;
      }
      if (process.env[PRODUCT.setting('API_KEY')]) {
        warning(`${PRODUCT.setting('API_KEY')} is set and is used instead.`);
      }
    });

  // ── logout ───────────────────────────────────────────────────────────
  program
    .command('logout')
    .description('End the sign-in on the server and forget it here')
    .option('--force', 'Forget it here even if the server cannot be reached to end it')
    .action(async (opts: { force?: boolean }) => {
      header('Logout');
      const login = savedLogin();
      if (!login) {
        info('Not signed in: nothing is saved.');
        return;
      }
      let ended = false;
      try {
        await signOut(login);
        ended = true;
      } catch (err) {
        if (err instanceof ApiError && err.status === 401) {
          info('The server had ended it already.');
        } else if (!opts.force) {
          reportApiError(`Not ended on the server, so it is kept (try again, or forget it here with \`${PRODUCT.command} logout --force\`)`, err);
          return;
        } else {
          warning('The server could not be told: it goes on there until it runs out, or is ended in the dashboard under Agents.');
        }
      }
      keepLogin(null);
      success(ended ? `Signed out of ${login.server}.` : 'Forgotten here.');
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
        error(`Not signed in to ${server}. Run \`${PRODUCT.command} login\` or set ${PRODUCT.setting('API_KEY')}.`);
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
        console.log(JSON.stringify({ ...me, server, credentials: sourceSaid(auth.source) }, null, 2));
        return;
      }
      header('Current User');
      success(`Signed in as ${bold(me.username)}`);
      info(`Role:        ${me.role}`);
      if (me.displayName) info(`Name:        ${me.displayName}`);
      if (me.email) info(`Email:       ${me.email}`);
      if (me.authMethod) info(`Auth method: ${me.authMethod}`);
      info(`Server:      ${server}`);
      info(`Credentials: ${auth.source === 'login' ? `${PRODUCT.command} login (${userConfigPath()})` : sourceSaid(auth.source)}`);
    });
}
