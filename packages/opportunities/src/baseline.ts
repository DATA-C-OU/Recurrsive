/**
 * @module opportunities/baseline
 *
 * What was there, and what the code added to it. An opportunity counts every
 * place its rule finds, and most of them were in the code before anybody
 * looked: a project is not failed for those, and is held to having no more.
 * So each opportunity keeps how many of its places were there (its
 * `baseline`), and what it has beyond them is what the code added.
 *
 * The measure is the one a change is judged by: how many places at each
 * severity or above. The baseline moves down when places are fixed, moves
 * with the count when it changes for a reason other than the code (another
 * version, a rule that sees more, an advisory published, a history that
 * moved), and never up by a change to the code.
 */

import { SeveritySchema, levelAdded, placesAtOrAbove, type Opportunity, type Severity } from '#core';

const LEVELS = SeveritySchema.options;
const NONE: readonly number[] = LEVELS.map(() => 0);

/** How many places an opportunity has at each severity or above, the most severe first. */
export function placesOf(o: Pick<Opportunity, 'locations' | 'severity'>): number[] {
  return placesAtOrAbove(o.locations.map((l) => l.severity ?? o.severity));
}

/** How many of them were there; all of them for one that records none. */
function wereThere(o: Pick<Opportunity, 'locations' | 'severity' | 'baseline'>): number[] {
  const { baseline } = o;
  return baseline ? LEVELS.map((level) => baseline[level]) : placesOf(o);
}

/** What the code added to an opportunity: the most severe level at which it has more places than were there, and both counts at that level. */
export interface Added {
  severity: Severity;
  now: number;
  were: number;
  /** The files that hold what was added, as far as the analyses that saw it tell. */
  in: string[];
}

/** What the code added to what was there; null when it has no more places, at any severity, than were there. */
export function addedTo(o: Pick<Opportunity, 'locations' | 'severity' | 'baseline' | 'added_in'>): Added | null {
  const [were, now] = [wereThere(o), placesOf(o)];
  const severity = levelAdded(were, now);
  if (!severity) return null;
  const level = LEVELS.indexOf(severity);
  return { severity, now: now[level]!, were: were[level]!, in: o.added_in ?? [] };
}

/** How many places an opportunity has in each file. */
function perFile(o: Pick<Opportunity, 'locations'>): Map<string, number> {
  const counts = new Map<string, number>();
  for (const l of o.locations) counts.set(l.file, (counts.get(l.file) ?? 0) + 1);
  return counts;
}

/**
 * Where what the code added is, after an analysis: the files named before
 * that still hold a place, and those that hold more places than they did,
 * when the code accounts for more (`grew`). Nothing once the opportunity has
 * no more places than were there.
 */
export function addedInAfter(
  before: Pick<Opportunity, 'locations' | 'added_in'> | undefined,
  now: Pick<Opportunity, 'locations' | 'severity' | 'baseline'>,
  grew: boolean,
): string[] | undefined {
  if (!addedTo(now)) return undefined;
  const [has, had] = [perFile(now), before ? perFile(before) : new Map<string, number>()];
  const kept = (before?.added_in ?? []).filter((file) => has.has(file));
  const more = grew ? [...has].filter(([file, n]) => n > (had.get(file) ?? 0)).map(([file]) => file) : [];
  return [...new Set([...kept, ...more])].sort();
}

/**
 * What was there, after an analysis. `before` is the opportunity as the
 * analysis before left it while it was open (nothing for one first seen, or
 * found again after an analysis had closed it), and `byCode` how many more
 * places, at each severity or above, a change to the code accounts for.
 *
 * At each level, what the code added is what the places exceed the earlier
 * baseline by, and never more than was added before plus what the code
 * accounts for now. So fixing places takes from what was added first; a
 * count that rose with no change to the code raises the baseline with it;
 * and a first analysis, where the code accounts for nothing, puts everything
 * in the baseline.
 */
export function baselineAfter(
  before: Pick<Opportunity, 'locations' | 'severity' | 'baseline'> | undefined,
  now: Pick<Opportunity, 'locations' | 'severity'>,
  byCode: readonly number[],
): Record<Severity, number> {
  const places = placesOf(now);
  const [had, were] = before ? [placesOf(before), wereThere(before)] : [NONE, NONE];
  const kept = (level: Severity): number => {
    const at = LEVELS.indexOf(level);
    const addedBefore = Math.max(0, had[at]! - were[at]!);
    const added = Math.min(Math.max(0, places[at]! - were[at]!), addedBefore + (byCode[at] ?? 0));
    return places[at]! - added;
  };
  return { critical: kept('critical'), high: kept('high'), medium: kept('medium'), low: kept('low'), info: kept('info') };
}

/** No place, at any severity: what the code accounts for when nothing shows it added one. */
export const NOTHING_ADDED: readonly number[] = NONE;
