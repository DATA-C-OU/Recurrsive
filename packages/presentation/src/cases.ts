/**
 * @module @recurrsive/presentation/cases
 *
 * An opportunity's cases as Markdown: what is wrong, where, and the code
 * there. The reports and the MCP tools write them with this; the dashboard
 * and the terminal draw the same cases.
 *
 * @packageDocumentation
 */

import { evidenceLines, inCode, placeCount, placeShown, plural, renderExcerpt, type PlaceWithCode, counted } from '@recurrsive/core';
import { stepIsFor, type OpportunityCase, type OpportunityCases } from '@recurrsive/opportunities';

/** Text between fences longer than any run of backticks in it: whatever a repository's code holds, the block ends where it ends. */
export function fenced(text: string): string[] {
  const longest = (text.match(/`{3,}/g) ?? []).reduce((most, run) => Math.max(most, run.length), 2);
  const fence = '`'.repeat(longest + 1);
  return [fence, text, fence];
}

/** A place's name, leading to it on the repository's host when its address is known, and what is to be said of it. */
function placeLine(place: PlaceWithCode): string {
  const { name, note } = placeShown(place);
  const link = place.about?.kind === 'project' ? name : place.url ? `[\`${name}\`](${place.url})` : `\`${name}\``;
  return note ? `${link} (${note})` : link;
}

/** How a place is reached, a step a line: what happens there, where, and the line itself. */
function wayLines({ way }: PlaceWithCode): string[] {
  if (!way || way.length === 0) return [];
  return ['How it is reached:', '', ...way.map((step, i) => {
    const at = `\`${step.file}:${step.start_line}\``;
    return `${i + 1}. ${inCode(step.says)} at ${step.url ? `[${at}](${step.url})` : at}${step.text ? `: ${inCode(step.text, 160)}` : ''}`;
  }), ''];
}

/** The place to read beside another, with its code. */
function besideLines({ beside }: PlaceWithCode): string[] {
  if (!beside) return [];
  const { says, ...place } = beside;
  return [`Beside it, ${says}: ${placeLine(place)}`, ...(place.code ? ['', ...fenced(renderExcerpt(place.code))] : []), ''];
}

/** Places of one case written out, at most; the others are counted. */
const PLACES_SHOWN = 5;

/** What stands under a case's statement: its places with their code, and what else it rests on. */
export function caseBody(c: OpportunityCase): string[] {
  const places = c.locations.slice(0, PLACES_SHOWN);
  const more = placeCount(c.locations.slice(PLACES_SHOWN));
  return [
    ...places.flatMap((place) => [...wayLines(place), placeLine(place), ...(place.code ? ['', ...fenced(renderExcerpt(place.code))] : []), '', ...besideLines(place)]),
    ...(more > 0 ? [`and ${plural(more, 'more place')}`, ''] : []),
    // What it rests on besides the code: the commits a rule counted
    ...c.evidence.flatMap((e) => {
      const [description = e.description, ...rest] = evidenceLines(e);
      return [description, '', ...rest.map((line) => `- ${inCode(line, 200)}`), ...(rest.length > 0 ? [''] : [])];
    }),
  ];
}

/** What to change first, as Markdown lines: each step with what it is for, its command under it. Nothing where no change is for several findings and none is a command. */
export function stepLines({ steps, case_count: count }: Pick<OpportunityCases, 'steps' | 'case_count'>): string[] {
  if (steps.length === 0) return [];
  return ['Start here:', '', ...steps.flatMap((step, i) => [
    `${i + 1}. ${[step.says, stepIsFor(step, count)].filter(Boolean).join(' ')}${step.run?.dir ? ` Run it in \`${step.run.dir}\`.` : ''}`,
    '',
    ...(step.run ? [...fenced(step.run.command), ''] : []),
  ])];
}

/** Cases as Markdown lines, numbered, with how many more there are and why some have no code. */
export function caseLines({ cases, case_count: count, code_note: note }: OpportunityCases): string[] {
  const more = count - cases.length;
  return [
    ...(note ? [`_${note}_`, ''] : []),
    ...cases.flatMap((c, i) => [`${i + 1}. ${c.statement}`, '', ...caseBody(c)]),
    ...(more > 0 ? [`and ${counted(more)} more`, ''] : []),
  ];
}
