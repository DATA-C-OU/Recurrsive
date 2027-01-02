/**
 * What the product said when it was run (scripts/results.mjs writes it): the
 * example, the projects measured, the catalog of the rules and what each finds
 * and advises in an example. Every number
 * and every line of code the site shows of the product comes from here.
 */

import results from '@/data/results.json';
import catalog from '@/data/rules.json';
import examples from '@/data/examples.json';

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

/** A line of a change: what becomes of it, and its pieces. */
export interface ChangedLine {
  /** Its number, where the change is of a file that has more. */
  n?: number;
  is: string;
  pieces: Piece[];
}

/** What a rule finds and what it advises, as the change to a small project that the rule itself checked. */
export interface RuleExample {
  language: string;
  files: Array<{ file: string; lines: ChangedLine[] }>;
  /** What the git history says, for a rule that reads it, and what it says once it is settled. */
  history?: string;
  later?: string;
}

export interface Rule {
  id: string;
  /** The address of its own page. */
  page: string;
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
  /** What no analysis can see of the fix, and a person has to do or look at; null where nothing stays. */
  checkYourself: string | null;
  /** The languages whose code it reads; null for one that reads the repository itself. */
  languages: string[] | null;
}

/** One thing to do on a project's list, and how many findings it settles. */
export interface Holding {
  title: string;
  severity: string;
  findings: number;
}

/** What a separate AI reviewer, not shown the rules, said of findings on public projects the rules had never run on, and how many of the false and the true ones are no longer reported since. */
export const REVIEWED = results.reviewed;

export const MADE = results.made;
export const EXAMPLE: Omit<typeof results.example, 'opportunities'> & { opportunities: ShownOpportunity[] } = results.example;
export const PROJECTS = results.projects;
export const ANALYZERS: ReadonlyArray<{ id: string; name: string; description: string; rules: Rule[] }> = catalog;

export const RULES = ANALYZERS.flatMap((a) => a.rules);
const EXAMPLES: Readonly<Record<string, readonly RuleExample[]>> = examples;
/** A rule's examples, one for each language it reads. */
export const examplesOf = (rule: Rule): readonly RuleExample[] => EXAMPLES[rule.id] ?? [];
export const JUDGED = RULES.filter((r) => r.judged).length;

/** "24 December 2026". */
export const dated = (day: string): string => new Intl.DateTimeFormat('en-GB', { dateStyle: 'long', timeZone: 'UTC' }).format(new Date(`${day}T00:00:00Z`));
/** "71,304". */
export const counted = (n: number): string => n.toLocaleString('en-US');
export const percent = (x: number): string => `${Math.round(x * 100)}%`;

/** A small number as a text says it: "four public projects". */
export const inWords = (n: number): string => ['no', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten'][n] ?? String(n);
