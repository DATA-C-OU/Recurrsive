/**
 * @module @recurrsive/cli/output/terminal
 *
 * ANSI color helpers, progress spinners, box drawing, and table
 * formatting for the Recurrsive CLI. Uses raw ANSI escape codes so
 * there are zero runtime dependencies.
 *
 * @packageDocumentation
 */

import type { Severity } from '@recurrsive/core';
import { inlinePieces, largest } from '@recurrsive/core';

// ---------------------------------------------------------------------------
// ANSI Escape Helpers
// ---------------------------------------------------------------------------

const ESC = '\x1b[';

/** What decides about color of a stream the CLI writes to: whether it is a terminal, and what that terminal shows. */
export interface OutputStream {
  isTTY?: boolean;
  hasColors?: (env?: object) => boolean;
}

/**
 * Whether a stream shows color. A terminal does, unless it cannot (`TERM=dumb`) or `NO_COLOR` asks it not to; a
 * file, a pipe and a log do not, where the codes would be written among the words. `FORCE_COLOR` says otherwise
 * for a log that renders them (`0` for never). Node decides about a terminal (`hasColors`).
 */
export function showsColor(stream: OutputStream, env: NodeJS.ProcessEnv): boolean {
  const forced = env['FORCE_COLOR'];
  if (forced) return forced !== '0' && forced !== 'false';
  if (env['NO_COLOR']) return false;
  return Boolean(stream.isTTY) && (stream.hasColors?.(env) ?? true);
}

/** The same words go to either stream, so they are colored only when both show it: neither ever receives raw codes. */
const colored = [process.stdout, process.stderr].every((stream) => showsColor(stream, process.env));

/**
 * Wrap text in an ANSI escape sequence pair.
 *
 * @param open - Opening escape code number.
 * @param close - Closing escape code number.
 * @param text - The text to wrap.
 * @returns Colorized string, or the text as it is where color is not shown.
 */
function ansi(open: number, close: number, text: string): string {
  if (!colored) return text;
  return `${ESC}${open}m${text}${ESC}${close}m`;
}

// ─── Style Functions ─────────────────────────────────────────────────────────

/**
 * Render text in bold.
 * @param text - Text to embolden.
 * @returns Bolded string.
 */
export function bold(text: string): string {
  return ansi(1, 22, text);
}

/**
 * Render text with dim intensity.
 * @param text - Text to dim.
 * @returns Dimmed string.
 */
export function dim(text: string): string {
  return ansi(2, 22, text);
}

// ─── Color Functions ────────────────────────────────────────────────────────

/**
 * Render text in red.
 * @param text - Text to color.
 * @returns Red-colored string.
 */
export function red(text: string): string {
  return ansi(31, 39, text);
}

/**
 * Render text in green.
 * @param text - Text to color.
 * @returns Green-colored string.
 */
export function green(text: string): string {
  return ansi(32, 39, text);
}

/**
 * Render text in yellow.
 * @param text - Text to color.
 * @returns Yellow-colored string.
 */
export function yellow(text: string): string {
  return ansi(33, 39, text);
}

/**
 * Render text in magenta.
 * @param text - Text to color.
 * @returns Magenta-colored string.
 */
export function magenta(text: string): string {
  return ansi(35, 39, text);
}

/**
 * Render text in cyan.
 * @param text - Text to color.
 * @returns Cyan-colored string.
 */
export function cyan(text: string): string {
  return ansi(36, 39, text);
}

// ─── Severity Colors ────────────────────────────────────────────────────────

/** A sentence as the engine writes it, what it quotes as code colored; between backticks where there is no color. */
export function withCode(text: string): string {
  return inlinePieces(text).map((piece) => (piece.code ? (colored ? cyan(piece.text) : `\`${piece.text}\``) : piece.text)).join('');
}

/**
 * Map a {@link Severity} value to a colored string.
 *
 * @param severity - The severity level.
 * @returns A colored, uppercased severity label.
 */
export function severityColor(severity: Severity): string {
  switch (severity) {
    case 'critical':
      return bold(red('CRITICAL'));
    case 'high':
      return red('HIGH');
    case 'medium':
      return yellow('MEDIUM');
    case 'low':
      return cyan('LOW');
    case 'info':
      return dim('INFO');
  }
}

/**
 * Map a severity to a single-character badge icon.
 *
 * @param severity - The severity level.
 * @returns A colored badge character.
 */
export function severityBadge(severity: Severity): string {
  switch (severity) {
    case 'critical':
      return red('⬤');
    case 'high':
      return red('●');
    case 'medium':
      return yellow('●');
    case 'low':
      return cyan('●');
    case 'info':
      return dim('○');
  }
}

// ─── Status Messages ─────────────────────────────────────────────────────────

/**
 * Print a success message to stdout.
 * @param message - The message text.
 */
export function success(message: string): void {
  console.log(`${green('✔')} ${message}`);
}

/**
 * Print an error message to stderr.
 * @param message - The message text.
 */
export function error(message: string): void {
  console.error(`${red('✖')} ${message}`);
}

/**
 * Print a warning message to stderr.
 * @param message - The message text.
 */
export function warning(message: string): void {
  console.error(`${yellow('⚠')} ${message}`);
}

/**
 * Print an info message to stdout.
 * @param message - The message text.
 */
export function info(message: string): void {
  console.log(`${cyan('ℹ')} ${message}`);
}

// ─── Box Drawing ─────────────────────────────────────────────────────────────

/**
 * Draw a section header.
 *
 * @param title - The section title.
 */
export function header(title: string): void {
  console.log('');
  console.log(bold(cyan(`── ${title} ${'─'.repeat(Math.max(0, 50 - title.length))}`)));
  console.log('');
}

// ─── Progress Spinner ────────────────────────────────────────────────────────

const SPINNER_FRAMES = ['⠋', '⠙', '⠹', '⠸', '⠼', '⠴', '⠦', '⠧', '⠇', '⠏'];

/**
 * A simple CLI progress spinner using ANSI escape codes.
 */
export class Spinner {
  private interval: ReturnType<typeof setInterval> | null = null;
  private frameIndex = 0;
  private currentMessage: string;

  /**
   * @param message - Initial spinner message.
   */
  constructor(message: string) {
    this.currentMessage = message;
  }

  /**
   * Start the spinner animation.
   * @returns `this` for chaining.
   */
  start(): this {
    if (this.interval) return this;
    const isTTY = process.stderr.isTTY;

    if (!isTTY) {
      process.stderr.write(`${this.currentMessage}...\n`);
      return this;
    }

    process.stderr.write('\x1b[?25l'); // hide cursor
    this.interval = setInterval(() => {
      const frame = SPINNER_FRAMES[this.frameIndex % SPINNER_FRAMES.length]!;
      process.stderr.write(`\r${cyan(frame)} ${this.currentMessage}`);
      this.frameIndex++;
    }, 80);

    return this;
  }

  /**
   * Update the spinner message mid-flight.
   * @param message - New message text.
   */
  update(message: string): void {
    this.currentMessage = message;
  }

  /**
   * Stop the spinner with a success message.
   * @param finalMessage - Optional override message.
   */
  succeed(finalMessage?: string): void {
    this.stop();
    const msg = finalMessage ?? this.currentMessage;
    process.stderr.write(`\r${green('✔')} ${msg}\n`);
  }

  /**
   * Stop the spinner with a failure message.
   * @param finalMessage - Optional override message.
   */
  fail(finalMessage?: string): void {
    this.stop();
    const msg = finalMessage ?? this.currentMessage;
    process.stderr.write(`\r${red('✖')} ${msg}\n`);
  }

  /**
   * Stop the spinner without a final status message.
   */
  stop(): void {
    if (this.interval) {
      clearInterval(this.interval);
      this.interval = null;
    }
    if (process.stderr.isTTY) {
      process.stderr.write('\r\x1b[K'); // clear line
      process.stderr.write('\x1b[?25h'); // show cursor
    }
  }
}

// ─── Table Formatting ────────────────────────────────────────────────────────

/** Text without its terminal colors and styles. */
function stripStyles(s: string): string {
  return s.replace(/\x1b\[[0-9;]*m/g, '');
}

/** How many columns text takes on a terminal, its colors and styles not counted. */
function visibleLength(s: string): number {
  return [...stripStyles(s)].length;
}

/**
 * Render a simple ASCII table from rows of strings.
 *
 * @param headers - Column header labels.
 * @param rows - Array of rows, each row is an array of cell strings.
 * @returns Formatted table string.
 */
export function table(headers: string[], rows: string[][]): string {

  // Calculate column widths
  const widths = headers.map((h, i) => {
    const cellWidths = rows.map((r) => visibleLength(r[i] ?? ''));
    return largest(cellWidths, visibleLength(h));
  });

  const pad = (s: string, width: number): string => {
    const visible = visibleLength(s);
    return s + ' '.repeat(Math.max(0, width - visible));
  };

  const separator = widths.map((w) => '─'.repeat(w + 2)).join('┼');
  const headerLine = headers.map((h, i) => ` ${pad(bold(h), widths[i]!)} `).join('│');
  const dataLines = rows.map((row) =>
    row.map((cell, i) => ` ${pad(cell, widths[i]!)} `).join('│'),
  );

  return [headerLine, `─${separator}─`, ...dataLines].join('\n');
}

// ─── Visual Bar ──────────────────────────────────────────────────────────────

/**
 * Render a visual progress bar.
 *
 * @param value - Current value (0–max).
 * @param max - Maximum value.
 * @param width - Bar width in characters (default: 30).
 * @returns Rendered progress bar string.
 */
export function progressBar(value: number, max: number, width = 30): string {
  const ratio = Math.max(0, Math.min(1, value / max));
  const filled = Math.round(ratio * width);
  const empty = width - filled;

  let color: (s: string) => string;
  if (ratio >= 0.7) color = green;
  else if (ratio >= 0.4) color = yellow;
  else color = red;

  const bar = color('█'.repeat(filled)) + dim('░'.repeat(empty));
  return `${bar} ${bold(String(Math.round(ratio * 100)))}%`;
}

// ─── Banner ──────────────────────────────────────────────────────────────────

/**
 * Print the Recurrsive banner.
 */
export function banner(): void {
  // The box is measured from what it holds, so its right edge lines up whatever the words
  const lines = [`${magenta('◈')}  ${bold('RECURRSIVE')}`, dim('What to fix first, with the evidence,'), dim('and a check that the fix landed.')];
  const width = largest(lines.map((l) => visibleLength(l))) + 4;
  const row = (content = ''): string => cyan('  │') + '  ' + content + ' '.repeat(width - 2 - visibleLength(content)) + cyan('│');
  console.log('');
  console.log(cyan(`  ╭${'─'.repeat(width)}╮`));
  console.log(row());
  for (const l of lines) console.log(row(l));
  console.log(row());
  console.log(cyan(`  ╰${'─'.repeat(width)}╯`));
  console.log('');
}
