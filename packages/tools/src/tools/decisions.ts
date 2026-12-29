/**
 * The opportunities of a project on the Recurrsive server, and the team's
 * decisions on them. A decision recorded here is the team's record, made as
 * whoever the connection is (an analyst or admin) and kept in the audit trail: an accepted opportunity is the one the next analysis
 * verifies, and, when the project is tracked in its repository's issues, the
 * one opened there; a rejection says whether the finding was wrong here,
 * which recalibrates its rule for the project.
 *
 * - `list_server_opportunities` — the project's opportunities in rank order, filtered
 * - `get_server_opportunity` — one opportunity with its evidence, rank and issue
 * - `write_fix` — have the server's model write a fix of one case, which the rules prove
 * - `decide_opportunities` — record a decision on one or several: take on, mark the work done, set aside
 * - `undo_decisions` — take the latest decision back
 */

import { z } from 'zod';
import { OpportunityCategorySchema, OpportunityStatusSchema, placeName, placeShown, plural, renderExcerpt, SeveritySchema } from '@recurrsive/core';
import { apiGet, apiGetList, apiPost, apiErrorResult } from '../api.js';
import type { ServerFix, ServerOpportunity, ServerOpportunityWithCases } from '../server-types.js';
import { errorResult, jsonResult } from './result.js';
import { defineTool, narrowed, ofProject, type Toolbox } from './define.js';

/** The statuses a person (or an agent acting for one) may set: "validated" is the next analysis's to set. */
const DECIDABLE = OpportunityStatusSchema.exclude(['validated']).options;

/** A decision in the words its button has. */
function decisionWords(status: (typeof DECIDABLE)[number], what: string, wrong: boolean | undefined): string {
  if (status === 'rejected') return `Reject ${what}: ${wrong ? 'wrong here' : 'real, but not worth doing'}`;
  if (status === 'implemented') return `Mark ${what} fixed`;
  return `${{ proposed: 'Reopen', accepted: 'Accept', in_progress: 'Start work on', archived: 'Archive' }[status]} ${what}`;
}

/** One opportunity as a list shows it: enough to choose one and ask for it by id. */
function summary(o: ServerOpportunity) {
  const first = o.locations[0];
  return {
    id: o.id,
    rank: o.ranking.rank,
    title: o.title,
    severity: o.severity,
    category: o.category,
    status: o.status,
    places: o.locations.length,
    first_place: first ? placeName(first) : null,
  };
}

/** Cases given of one opportunity, at most: what an agent works through before it asks again. */
const CASES_GIVEN = 20;

/**
 * One opportunity in full, as an agent reads it: each case with its places
 * and their code as numbered text. The places and evidence a case already
 * says are not repeated; without cases (the latest analysis found nothing of
 * it) they are all there is of where it was. The prompt for another agent says
 * all of this once more, so it is left out.
 */
function inFull({ cases, evidence, locations, fix: _prompt, fixes, ...o }: ServerOpportunityWithCases) {
  if (cases.length === 0) return { ...o, evidence, locations };
  const written = new Map((fixes?.asked ?? []).map(({ finding_id: id, ...fix }) => [id, fix]));
  return {
    ...o,
    ...(fixes?.refused ? { no_fix_is_written: fixes.refused } : {}),
    cases: cases.slice(0, CASES_GIVEN).map((c) => ({
      finding_id: c.finding_id,
      statement: c.statement,
      severity: c.severity,
      places: c.locations.map((l) => ({
        at: placeShown(l).name,
        ...(placeShown(l).note ? { note: placeShown(l).note } : {}),
        // Its own severity, when it is not the case's
        ...(l.severity ? { severity: l.severity } : {}),
        // How it is reached: each step, where it is and its line
        ...(l.way ? { way: l.way.map((step) => ({ says: step.says, at: `${step.file}:${step.start_line}`, ...(step.text ? { code: step.text } : {}) })) } : {}),
        ...(l.code ? { code: renderExcerpt(l.code) } : {}),
        // What to read beside it: the copy that was repaired
        ...(l.beside ? { beside: { says: l.beside.says, at: placeShown(l.beside).name, ...(l.beside.code ? { code: renderExcerpt(l.beside.code) } : {}) } } : {}),
        ...(l.url ? { url: l.url } : {}),
      })),
      ...(c.evidence.length > 0 ? { evidence: c.evidence } : {}),
      // What the server's model wrote of it, when it was asked, and what the rules said of that
      ...(written.has(c.finding_id) ? { fix: written.get(c.finding_id) } : {}),
      ...(fixes?.refused_of[c.finding_id] ? { no_fix_is_written: fixes.refused_of[c.finding_id] } : {}),
    })),
  };
}

/**
 * Put the decision tools in a box.
 *
 * @param box - Where they are put.
 */
export function registerDecisionTools(box: Toolbox): void {
  defineTool(
    box,
    'list_server_opportunities',
    ofProject('viewer'),
    'List the opportunities of a project on the Recurrsive server, in rank order (the highest priority open ' +
    'one first), as its latest analysis and the decisions recorded since leave them: id, rank, title, severity, category, ' +
    'status and where it is. Filter by status ("open" for those not yet resolved, or one status), category or severity. ' +
    'These are the team\'s opportunities, with their decisions.',
    {
      status: z.enum([...OpportunityStatusSchema.options, 'open', 'closed']).optional().describe('One status, or "open" (not yet decided or resolved) or "closed"'),
      category: OpportunityCategorySchema.optional().describe('Only this category'),
      severity: SeveritySchema.optional().describe('Only this severity'),
      limit: z.number().int().min(1).max(500).optional().describe('At most this many (default 20)'),
    },
    async ({ status, category, severity, limit }) => {
      const params = new URLSearchParams({ limit: String(limit ?? 20) });
      if (status) params.set('status', status);
      if (category) params.set('category', category);
      if (severity) params.set('severity', severity);
      try {
        const { items, total } = await apiGetList<ServerOpportunity>(`/api/v1/opportunities?${params.toString()}`);
        return jsonResult({ opportunities: items.map(summary), total });
      } catch (error) {
        return apiErrorResult(error, 'list the server\'s opportunities');
      }
    },
    ({ status, severity, category }) => narrowed('Opportunities', status, severity, category),
  );

  defineTool(
    box,
    'get_server_opportunity',
    ofProject('viewer'),
    'Get one opportunity of a project on the Recurrsive server by its id (from list_server_opportunities): ' +
    'what is wrong case by case with the code at each place and, where a rule followed calls or imports to it, the steps that lead there, each with its line (the 20 most severe cases; case_count says how many there are), recommendation, the changes to start with, each for many of the cases at once and with its command where one does it (steps), effort, impact, validation plan, rank and priority, the fix `write_fix` wrote of a case with what the rules said of it, the ' +
    'decision recorded on it with its reason, and the issue it is tracked in when its project is tracked in its ' +
    'repository\'s issues.',
    {
      id: z.string().min(1).describe('The opportunity\'s id, as list_server_opportunities returns it'),
    },
    async ({ id }) => {
      try {
        return jsonResult(inFull(await apiGet<ServerOpportunityWithCases>(`/api/v1/opportunities/${encodeURIComponent(id)}`)));
      } catch (error) {
        return apiErrorResult(error, `get opportunity ${id}`);
      }
    },
    () => 'An opportunity, case by case',
  );

  defineTool(
    box,
    'write_fix',
    ofProject('analyst', 'writes', 'reaches out'),
    'Have the language model of the Recurrsive server write a fix of one case of an opportunity, and the rules prove it on a copy of the project: ' +
    'it is proven when the rule no longer finds the case, no rule finds anything new, every file still parses and every import still leads to a file; what is not is given back with why. ' +
    'Nothing changes in the repository. The answer is at once and the fix takes some minutes: get_server_opportunity then has it on its case, ' +
    'with the change (`fix.diff`, which `git apply` takes when `applies`: not where a credential in it was redacted), what it leaves to a person, `proven`, in `meets` the other fixes written against the same lines, of which one can be made, and in `pull_request` the one a person opened it as. No test of the project is run by it. ' +
    'It costs the workspace\'s model budget: a coding agent that has the repository can write the fix itself, and ask check_change of it.',
    {
      id: z.string().min(1).max(64).describe('The opportunity\'s id'),
      finding_id: z.string().min(1).max(64).optional().describe('The case to fix, by the finding_id get_server_opportunity gives it (default: the most severe one a fix can be written of)'),
    },
    async ({ id, finding_id: finding }) => {
      try {
        const { state, why, finding_id: its } = await apiPost<ServerFix>(`/api/v1/opportunities/${encodeURIComponent(id)}/fix`, finding ? { finding_id: finding } : {});
        return jsonResult({ finding_id: its, state, ...(why ? { why } : {}), next: 'Read it with get_server_opportunity: the case has it once it is written.' });
      } catch (error) {
        return apiErrorResult(error, 'have a fix written');
      }
    },
    () => 'Write a fix, proven by the rules',
  );

  const ids = z.array(z.string().min(1).max(64)).min(1).max(200).describe('The opportunities\' ids; one or several');

  defineTool(
    box,
    'decide_opportunities',
    ofProject('analyst', 'writes'),
    'Record a decision on one or several opportunities of a project on the Recurrsive server, in the name of whoever ' +
    'asks (kept in the audit trail). "accepted" takes them on: the next analysis then verifies the fix, and ' +
    'a project tracked in its repository\'s issues opens one for each. "in_progress" and "implemented" follow the work. ' +
    '"rejected" sets them aside and needs false_positive: true when the finding is wrong here (lowers the rule\'s ' +
    'confidence for the project), false when it is real but not worth doing; give the reason. "archived" sets them aside ' +
    'without a judgment; "proposed" reopens them. "validated" is never set by hand: an analysis sets it when the rule no ' +
    'longer finds the problem. Those the decision cannot be made on from where they stand are refused, each with the moves it ' +
    'allows, and the others are decided. undo_decisions takes it back.',
    {
      ids,
      status: z.enum(DECIDABLE).describe('The decision'),
      reason: z.string().min(1).max(2000).optional().describe('Why, in a sentence a teammate reads (shown with the decision, and on its issue)'),
      false_positive: z.boolean().optional().describe('With "rejected" only: true when the finding is wrong here, false when it is real but not worth doing'),
    },
    async ({ ids: on, status, reason, false_positive: falsePositive }) => {
      if (status === 'rejected' && falsePositive === undefined) {
        return errorResult('A rejection says whether the finding is wrong here: pass false_positive (true: a false positive, which lowers the rule\'s confidence for the project; false: real but not worth doing).');
      }
      if (status !== 'rejected' && falsePositive !== undefined) {
        return errorResult('false_positive goes with "rejected" only.');
      }
      return changed('decided', '/api/v1/opportunities/decisions', { ids: on, status, ...(reason ? { reason } : {}), ...(falsePositive !== undefined ? { false_positive: falsePositive } : {}) }, `record "${status}"`);
    },
    ({ ids: on, status, false_positive: wrong }) => decisionWords(status, plural(on.length, 'opportunity', 'opportunities'), wrong),
  );

  defineTool(
    box,
    'undo_decisions',
    ofProject('analyst', 'writes'),
    'Take back the latest decision on one or several opportunities of a project on the Recurrsive server, for a ' +
    'decision made by mistake: each is again as it was before it, its earlier reason included, and an issue the decision ' +
    'opened is closed. Only a decision made since the latest analysis can be undone; the audit trail keeps both.',
    { ids },
    async ({ ids: on }) => changed('undone', '/api/v1/opportunities/decisions/undo', { ids: on }, 'undo the decision'),
    ({ ids: on }) => `Take back the latest decision on ${plural(on.length, 'opportunity', 'opportunities')}`,
  );
}

/** What the server changed and what it refused, each with why; an error only when nothing changed. */
async function changed(name: 'decided' | 'undone', path: string, body: Record<string, unknown>, action: string) {
  try {
    const { changed: done, refused } = await apiPost<{ changed: ServerOpportunity[]; refused: Array<{ id: string; message: string }> }>(path, body);
    if (done.length === 0) return errorResult(`Could not ${action}: ${refused.map((r) => `${r.id}: ${r.message}`).join(' ')}`);
    return jsonResult({
      [name]: done.map((o) => ({ ...summary(o), decision_reason: o.decision_reason ?? null, false_positive: o.false_positive ?? null })),
      refused,
    });
  } catch (error) {
    return apiErrorResult(error, action);
  }
}
