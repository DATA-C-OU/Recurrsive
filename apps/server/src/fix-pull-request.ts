/**
 * What a proven fix is called and says where it is put up for review: what
 * was wrong and where, what the change does, what was checked and what was
 * not, and what stays with a person. The model's own words are kept as text,
 * so that nothing in them calls somebody or closes an issue.
 */

import { PRODUCT, CHECK_YOURSELF, placeName, sourceUrl, type Opportunity } from '#core';
import { ruleOf, type OpportunityCase } from '#opportunities';
import type { WrittenFix } from '#reasoning';
import { pagesOf } from './connections/accounts.js';
import type { IssueLink } from './connections/issues.js';
import type { ToOpen } from './connections/pull-requests.js';
import type { Place } from './connections/system.js';
import { asText, code, link, strong, theirs, type Line } from './connections/words.js';
import { opportunityLink } from './dashboard-links.js';

/** What a pull request is written from. */
export interface FixToOpen {
  project: { slug: string; repository: string };
  place: Place;
  opportunity: Pick<Opportunity, 'id' | 'tags' | 'reasoning' | 'validation'>;
  /** What the rule calls what it found. */
  title: string;
  case: Pick<OpportunityCase, 'finding_id' | 'statement' | 'locations'>;
  fix: WrittenFix;
  /** The issue the opportunity is worked in, where it is. */
  issue: IssueLink | null;
}

/** Its title, what it says, what its commit says and what its branch is called. */
export function pullRequestOf({ project, place, opportunity, title, case: its, fix, issue }: FixToOpen): Pick<ToOpen, 'title' | 'words' | 'message' | 'branch'> {
  const rule = ruleOf(opportunity);
  const [where] = its.locations;
  const called = `Fix: ${title}${where ? ` (${where.file})` : ''}`;
  const pages = pagesOf(project.repository, place);
  const page = opportunityLink(project.slug, opportunity.id);
  const check = opportunity.validation.check_yourself;
  const left: Line[] = [...fix.leaves.map(theirs), ...(check ? [[`${CHECK_YOURSELF}: ${check}`]] : [])];
  return {
    title: called,
    branch: `${PRODUCT.id}/${rule.split('.').at(-1)}-${its.finding_id.slice(0, 8)}`,
    message: `${called}\n\n${asText(fix.says)}\n`,
    words: [
      theirs(fix.says),
      [strong('What was wrong'), `: ${its.statement}`, ...(where ? [' At ', code(placeName(where), pages ? sourceUrl(pages, fix.commit, where) : undefined), '.'] : [])],
      [strong('What was checked'), `: on a copy of commit ${fix.commit.slice(0, 10)}, the rule \`${rule}\` no longer finds this, no rule finds anything new, every file it touches still parses, and every import still leads to a file. `, strong('Nothing of the project was run'), ': its own checks have to pass here.'],
      ...(left.length > 0 ? [[strong('Left to you')], { points: left }] : []),
      ...(issue ? [['Part of ', link(issue.label, issue.url), '.']] : []),
      { aside: [`Written by a language model (${fix.model}), proven by ${PRODUCT.name}'s rules and opened because a person pressed for it. `, ...(page ? [link(`The opportunity in ${PRODUCT.name}`, page), '. '] : []), 'Once it is merged, the next analysis says whether the fix landed.'] },
    ],
  };
}
