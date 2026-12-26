/**
 * @module @recurrsive/server/deliveries/events
 *
 * The events the server tells others about, each in the two forms a webhook
 * may ask for: data for a system, a message for people. Both are written
 * here, from the same facts, so neither says what the other does not know.
 *
 * @packageDocumentation
 */

import { CHECK_YOURSELF, counted, listed, plural, type Opportunity, type Severity } from '@recurrsive/core';
import { reaches } from '@recurrsive/engine';
import { outcomeCounts, type Outcome } from '@recurrsive/opportunities';
import { dashboardLink, opportunityLink, projectLink } from '../dashboard-links.js';
import type { ProjectRecord } from '../project-records.js';
import type { Message, WebhookFormat } from './formats.js';
import { readByPeople } from './formats.js';

/** An event a webhook may ask for. */
interface EventKind {
  /** What it is one of, as a list names it. */
  of: string;
  description: string;
  /** Somebody has something to do about it: what a channel is told unless it asks for more. */
  asks: boolean;
  /** It is about opportunities as they are found: a webhook says from what severity it wants them. */
  by_severity: boolean;
}

export const EVENT_KINDS = {
  'analysis.complete': { of: 'analyses that complete', description: 'An analysis finished: what it found, and how long it took', asks: false, by_severity: false },
  'analysis.failed': { of: 'analyses that fail', description: 'An analysis did not finish, and why', asks: true, by_severity: false },
  'opportunity.created': { of: 'new opportunities', description: 'What an analysis found that was not there before, all in one event', asks: true, by_severity: true },
  'outcome.grown': { of: 'opportunities with more occurrences', description: 'Something open is in more places than at the analysis before', asks: true, by_severity: true },
  'outcome.regressed': { of: 'fixes that came back', description: 'Something verified as fixed is found again', asks: true, by_severity: false },
  'outcome.validated': { of: 'verified fixes', description: 'An analysis confirmed that something is fixed', asks: false, by_severity: false },
  'opportunity.updated': { of: 'decisions', description: 'Somebody decided on an opportunity, with the reason they gave', asks: false, by_severity: false },
  'report.generated': { of: 'reports', description: 'A schedule wrote its report: its files, and where to download them', asks: false, by_severity: false },
} satisfies Record<string, EventKind>;

export type WebhookEvent = keyof typeof EVENT_KINDS;

/** Every event the server emits (see dispatch.ts). */
export const WEBHOOK_EVENTS = Object.keys(EVENT_KINDS) as readonly WebhookEvent[];

/** What a webhook is sent: its events, for which of the projects, and new or grown opportunities from which severity up. */
export interface Asked {
  events: WebhookEvent[];
  min_severity: Severity;
  /** The projects it is about, by id; null for every one, those to come too. */
  projects: string[] | null;
}

/** What a webhook asks for when nobody says: a system, everything; a channel, what somebody has something to do about. */
export function askedByDefault(format: WebhookFormat): Asked {
  return readByPeople(format)
    ? { events: WEBHOOK_EVENTS.filter((event) => EVENT_KINDS[event].asks), min_severity: 'high', projects: null }
    : { events: [...WEBHOOK_EVENTS], min_severity: 'info', projects: null };
}

/** What a webhook is sent, in a line: "Analyses that fail, new opportunities (high and up) and fixes that came back, of every project". */
export function askedInWords(asked: Asked, projectNames: readonly string[] | null): string {
  const from = asked.min_severity === 'info' ? '' : asked.min_severity === 'critical' ? ' (critical only)' : ` (${asked.min_severity} and up)`;
  const kinds = WEBHOOK_EVENTS.filter((event) => asked.events.includes(event)).map((event) => `${EVENT_KINDS[event].of}${EVENT_KINDS[event].by_severity ? from : ''}`);
  const what = kinds.length === WEBHOOK_EVENTS.length && !from ? 'everything that happens' : listed(kinds);
  const where = projectNames === null ? 'every project' : projectNames.length > 0 ? listed(projectNames) : 'no project: those it was for are gone';
  return `${what.charAt(0).toUpperCase()}${what.slice(1)}, of ${where}`;
}

/** What is told of an opportunity. */
export type Told = Pick<Opportunity, 'id' | 'title' | 'severity' | 'category'> & { rule: string | undefined; locations: number };

export const toldOf = (o: Opportunity): Told => ({ id: o.id, title: o.title, severity: o.severity, category: o.category, rule: o.tags?.[0], locations: o.locations.length });

/** Something that happened, to be told to the webhooks that ask for it. */
export interface Happening {
  /** `test` goes to one webhook, when somebody asks for it. */
  event: WebhookEvent | 'test';
  /** The project it is about, as it is registered; null when it is about none. */
  project: Pick<ProjectRecord, 'id' | 'name' | 'slug'> | null;
  /** For an event that is asked for by severity: the opportunities it is about. A webhook gets those it asks for, and nothing when none is left. */
  opportunities?: readonly Told[];
  /** Where a person reads about it. */
  url(of: readonly Told[]): string | null;
  /** What a system is sent beside the project and the address of the page. */
  data(of: readonly Told[]): Record<string, unknown>;
  /** What people are told. */
  message(of: readonly Told[]): Omit<Message, 'url'>;
}

/** What a webhook gets of a happening: undefined when it does not ask for it. */
export function partFor(asked: Asked, happening: Happening): readonly Told[] | undefined {
  const { event, project, opportunities = [] } = happening;
  if (event === 'test') return [];
  if (!asked.events.includes(event)) return undefined;
  if (asked.projects && !(project && asked.projects.includes(project.id))) return undefined;
  if (!EVENT_KINDS[event].by_severity) return opportunities;
  const part = opportunities.filter((o) => reaches(o.severity, asked.min_severity));
  return part.length > 0 ? part : undefined;
}

type About = NonNullable<Happening['project']>;

/** An analysis that completed. */
export const completed = (project: About, data: Record<string, unknown>, found: { findingCount: number; opportunityCount: number }): Happening => ({
  event: 'analysis.complete',
  project,
  url: () => projectLink(project.slug),
  data: () => data,
  message: () => ({ title: `${project.name}: analysis complete`, lines: [`${plural(found.opportunityCount, 'open opportunity', 'open opportunities')}, ${plural(found.findingCount, 'finding')}`] }),
});

/** An analysis that failed, and why. */
export const failed = (project: About, data: Record<string, unknown>, error: string): Happening => ({
  event: 'analysis.failed',
  project,
  url: () => projectLink(project.slug),
  data: () => data,
  message: () => ({ title: `${project.name}: the analysis failed`, lines: [error] }),
});

/** Most opportunities an event lists, and most a message does. */
const MOST_IN_DATA = 100;
const MOST_IN_MESSAGE = 8;

/** What an analysis found that was not there before. */
export const found = (project: About, runId: unknown, opportunities: readonly Told[]): Happening => ({
  event: 'opportunity.created',
  project,
  opportunities,
  url: (of) => (of.length === 1 ? opportunityLink(project.slug, of[0]!.id) : projectLink(project.slug, 'opportunities')),
  data: (of) => ({ runId, count: of.length, opportunities: of.slice(0, MOST_IN_DATA) }),
  message: (of) => ({
    title: `${project.name}: ${plural(of.length, 'new opportunity', 'new opportunities')}`,
    lines: [...of.slice(0, MOST_IN_MESSAGE).map((o) => `${o.severity}: ${o.title}`), ...(of.length > MOST_IN_MESSAGE ? [`and ${counted(of.length - MOST_IN_MESSAGE)} more`] : [])],
  }),
});

/** The kinds of outcome that are told: each its own event. */
export const OUTCOME_EVENTS = { validated: 'outcome.validated', regressed: 'outcome.regressed', grown: 'outcome.grown' } as const;
export type ToldOutcome = Outcome & { kind: keyof typeof OUTCOME_EVENTS };
const OUTCOME_SAYS = { validated: 'fix verified', regressed: 'a fix came back', grown: 'more occurrences' } as const;

/** What no analysis could see of a verified fix, and somebody has to do or look at. */
const toCheck = (outcome: ToldOutcome, { validation }: Opportunity): string | undefined => (outcome.kind === 'validated' ? validation.check_yourself : undefined);

/** What an analysis verified of an opportunity, or saw come back or grow. */
export const verified = (project: About, data: Record<string, unknown>, outcome: ToldOutcome, opportunity: Opportunity): Happening => ({
  event: OUTCOME_EVENTS[outcome.kind],
  project,
  opportunities: [toldOf(opportunity)],
  url: () => opportunityLink(project.slug, opportunity.id),
  data: () => ({ ...data, title: opportunity.title, severity: opportunity.severity, ...(toCheck(outcome, opportunity) ? { check_yourself: toCheck(outcome, opportunity) } : {}) }),
  message: () => ({
    title: `${project.name}: ${OUTCOME_SAYS[outcome.kind]}`,
    lines: [`${opportunity.severity}: ${opportunity.title}`, outcomeCounts(outcome), ...(toCheck(outcome, opportunity) ? [`${CHECK_YOURSELF}: ${toCheck(outcome, opportunity)}`] : [])],
  }),
});

/** A decision on an opportunity, or one taken back. */
export const decided = (project: About, data: Record<string, unknown>, decision: { id: string; title: string; from?: string; to: string; reason?: string }): Happening => ({
  event: 'opportunity.updated',
  project,
  url: () => opportunityLink(project.slug, decision.id),
  data: () => data,
  message: () => ({
    title: `${project.name}: ${decision.title}`,
    lines: [`${decision.from ? `${inWords(decision.from)} → ` : ''}${inWords(decision.to)}`, ...(decision.reason ? [decision.reason] : [])],
  }),
});

const inWords = (status: string): string => status.replace(/_/g, ' ');

/** A schedule's run that wrote its report. */
export const reported = (project: About, schedule: { id: string; name: string }, run: { id: string; opportunityCount: number; files: ReadonlyArray<{ format: string }> }): Happening => ({
  event: 'report.generated',
  project,
  url: () => projectLink(project.slug, 'reports'),
  data: () => ({ schedule, run: { id: run.id, opportunityCount: run.opportunityCount, files: run.files } }),
  message: () => ({
    title: `${project.name}: the report "${schedule.name}" is ready`,
    lines: [`${plural(run.opportunityCount, 'open opportunity', 'open opportunities')}, as ${listed(run.files.map((f) => f.format))}`],
  }),
});

/** That a webhook works, and what it will be sent. */
export const tested = (sends: string): Happening => ({
  event: 'test',
  project: null,
  url: () => dashboardLink(),
  data: () => ({ message: 'This is a test delivery from Recurrsive.', sends }),
  message: () => ({ title: 'Recurrsive posts here', lines: [sends] }),
});
