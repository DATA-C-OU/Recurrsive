/**
 * What the product said when it was run (scripts/results.mjs writes it): the
 * example, the projects measured and the catalog of the rules. Every number
 * and every line of code the site shows of the product comes from here.
 */

import results from '@/data/results.json';
import catalog from '@/data/rules.json';

/** A piece of a line of code, with what it is when it has a color of its own. */
export interface Piece {
  text: string;
  kind?: string;
}

/** A place the product pointed at, as it draws it: the lines around it, and those it points at. */
export interface Place {
  file: string;
  name: string;
  marks?: Array<{ from: number; to: number }>;
  about?: { kind: string };
  url?: string;
  lines?: Array<{ n: number; pieces: Piece[] }>;
  gap?: { from: number; to: number };
  /** How severe it is there, when that is not its opportunity's severity. */
  severity?: string;
}

export interface ShownOpportunity {
  id: string;
  title: string;
  rule: string;
  severity: string;
  category: string;
  confidence: number;
  rank: number;
  formula: string;
  hours: number;
  why: string;
  fix: string;
  /** Findings in all; `cases` are the first of them. */
  found: number;
  cases: Array<{ statement: string; places: Place[] }>;
}

export interface Rule {
  id: string;
  title: string;
  severity: string;
  precision: number;
  /** Whether reviewers judged findings of it, so that its precision is more than its author's estimate. */
  judged: boolean;
  basis: string;
  /** What the rest of the world calls it; an entry of a public catalog with its address there. */
  knownAs: Array<{ name: string; address?: string }>;
  why: string;
  fix: string;
  /** The languages whose code it reads; null for one that reads the repository itself. */
  languages: string[] | null;
}

export const MADE = results.made;
export const EXAMPLE: Omit<typeof results.example, 'opportunities'> & { opportunities: ShownOpportunity[] } = results.example;
export const PROJECTS = results.projects;
export const ANALYZERS: ReadonlyArray<{ id: string; name: string; description: string; rules: Rule[] }> = catalog;

export const RULES = ANALYZERS.flatMap((a) => a.rules);
export const JUDGED = RULES.filter((r) => r.judged).length;

/** "24 December 2026". */
export const dated = (day: string): string => new Intl.DateTimeFormat('en-GB', { dateStyle: 'long', timeZone: 'UTC' }).format(new Date(`${day}T00:00:00Z`));
/** "71,304". */
export const counted = (n: number): string => n.toLocaleString('en-US');
export const percent = (x: number): string => `${Math.round(x * 100)}%`;
