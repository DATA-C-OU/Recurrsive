/**
 * Standard 5-field cron expressions, evaluated in UTC.
 *
 *   minute hour day-of-month month day-of-week
 *
 * Fields accept `*`, numbers, ranges `a-b`, lists `a,b`, and steps `*\/n`,
 * `a-b/n`, `a/n`. Day of week is 0–7 (0 and 7 are Sunday). As in Vixie cron,
 * when both day-of-month and day-of-week are restricted a day matches if
 * either does; when one is `*`, only the other applies.
 */

export class CronError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'CronError';
  }
}

interface Field {
  values: Set<number>;
  /** The field was `*` (unrestricted), which matters for the day rule. */
  any: boolean;
}

export interface Cron {
  minute: Field;
  hour: Field;
  dayOfMonth: Field;
  month: Field;
  dayOfWeek: Field;
}

const BOUNDS: Array<[string, number, number]> = [
  ['minute', 0, 59],
  ['hour', 0, 23],
  ['day of month', 1, 31],
  ['month', 1, 12],
  ['day of week', 0, 7],
];

function int(text: string, name: string, min: number, max: number): number {
  if (!/^\d+$/.test(text)) throw new CronError(`${name}: "${text}" is not a number`);
  const n = Number(text);
  if (n < min || n > max) throw new CronError(`${name}: ${n} is outside ${min}–${max}`);
  return n;
}

function parseField(text: string, name: string, min: number, max: number): Field {
  const values = new Set<number>();
  for (const part of text.split(',')) {
    const [range, stepText] = part.split('/');
    if (range === undefined || range === '' || part.split('/').length > 2) throw new CronError(`${name}: "${part}" is not valid`);
    const step = stepText === undefined ? 1 : int(stepText, name, 1, max);
    let lo: number;
    let hi: number;
    if (range === '*') {
      lo = min;
      hi = max;
    } else if (range.includes('-')) {
      const [a, b] = range.split('-');
      lo = int(a ?? '', name, min, max);
      hi = int(b ?? '', name, min, max);
      if (lo > hi) throw new CronError(`${name}: range ${lo}-${hi} is reversed`);
    } else {
      lo = int(range, name, min, max);
      hi = stepText === undefined ? lo : max;
    }
    for (let v = lo; v <= hi; v += step) values.add(v);
  }
  return { values, any: text === '*' };
}

/** Parse and validate; throws CronError naming the problem. */
export function parseCron(expression: string): Cron {
  const parts = expression.trim().split(/\s+/);
  if (parts.length !== 5) throw new CronError(`expected 5 fields (minute hour day-of-month month day-of-week), got ${parts.length}`);
  const [minute, hour, dayOfMonth, month, dayOfWeek] = parts.map((p, i) => {
    const [name, min, max] = BOUNDS[i]!;
    return parseField(p, name, min, max);
  }) as [Field, Field, Field, Field, Field];
  if (dayOfWeek.values.has(7)) dayOfWeek.values.add(0);
  return { minute, hour, dayOfMonth, month, dayOfWeek };
}

function dayMatches(cron: Cron, d: Date): boolean {
  const dom = cron.dayOfMonth.values.has(d.getUTCDate());
  const dow = cron.dayOfWeek.values.has(d.getUTCDay());
  if (cron.dayOfMonth.any && cron.dayOfWeek.any) return true;
  if (cron.dayOfMonth.any) return dow;
  if (cron.dayOfWeek.any) return dom;
  return dom || dow;
}

/**
 * The first time strictly after `after` (UTC) that matches, or null when the
 * expression cannot match within 5 years (e.g. `0 0 31 2 *`).
 */
export function nextRun(expression: string | Cron, after: Date = new Date()): Date | null {
  const cron = typeof expression === 'string' ? parseCron(expression) : expression;
  const t = new Date(after.getTime());
  t.setUTCSeconds(0, 0);
  t.setUTCMinutes(t.getUTCMinutes() + 1);
  const limit = after.getTime() + 5 * 366 * 86_400_000;
  while (t.getTime() <= limit) {
    if (!cron.month.values.has(t.getUTCMonth() + 1)) {
      t.setUTCMonth(t.getUTCMonth() + 1, 1);
      t.setUTCHours(0, 0, 0, 0);
      continue;
    }
    if (!dayMatches(cron, t)) {
      t.setUTCDate(t.getUTCDate() + 1);
      t.setUTCHours(0, 0, 0, 0);
      continue;
    }
    if (!cron.hour.values.has(t.getUTCHours())) {
      t.setUTCHours(t.getUTCHours() + 1, 0, 0, 0);
      continue;
    }
    if (!cron.minute.values.has(t.getUTCMinutes())) {
      t.setUTCMinutes(t.getUTCMinutes() + 1, 0, 0);
      continue;
    }
    return t;
  }
  return null;
}
