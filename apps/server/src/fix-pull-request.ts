/**
 * What the pull request of a proven fix is called and says: what was wrong
 * and where, what the change does, what was checked and what was not, and
 * what stays with a person. The model's own words are kept as text, so that
 * nothing in them calls somebody or closes an issue.
 */

import { CHECK_YOURSELF, placeName, sourceUrl, type Opportunity } from '@recurrsive/core';
import { ruleOf, type OpportunityCase } from '@recurrsive/opportunities';
import type { WrittenFix } from '@recurrsive/reasoning';
import type { GitHubRepository } from './connections/github.js';
import type { IssueLink } from './connections/issues.js';
import { asText, type ToOpen } from './connections/pull-requests.js';
import { opportunityLink } from './dashboard-links.js';

/** What a pull request is written from. */
export interface FixToOpen {
  project: { slug: string };
  repository: GitHubRepository;
  opportunity: Pick<Opportunity, 'id' | 'tags' | 'reasoning' | 'validation'>;
  /** What the rule calls what it found. */
  title: string;
  case: Pick<OpportunityCase, 'finding_id' | 'statement' | 'locations'>;
  fix: WrittenFix;
  /** The issue the opportunity is worked in, where it is. */
  issue: IssueLink | null;
}

/** Its title, its body, what its commit says and what its branch is called. */
export function pullRequestOf({ project, repository, opportunity, title, case: its, fix, issue }: FixToOpen): Pick<ToOpen, 'title' | 'body' | 'message' | 'branch'> {
  const rule = ruleOf(opportunity);
  const [place] = its.locations;
  const called = `Fix: ${title}${place ? ` (${place.file})` : ''}`;
  const says = asText(fix.says);
  const page = { kind: 'github', web: `${repository.web}/${repository.owner}/${repository.name}` } as const;
  const link = opportunityLink(project.slug, opportunity.id);
  const check = opportunity.validation.check_yourself;
  const left = [...fix.leaves.map(asText), ...(check ? [`${CHECK_YOURSELF}: ${check}`] : [])];
  return {
    title: called,
    branch: `recurrsive/${rule.split('.').at(-1)}-${its.finding_id.slice(0, 8)}`,
    message: `${called}\n\n${says}\n`,
    body: [
      says,
      '',
      `**What was wrong**: ${its.statement}${place ? ` At [\`${placeName(place)}\`](${sourceUrl(page, fix.commit, place)}).` : ''}`,
      '',
      `**What was checked**: on a copy of commit ${fix.commit.slice(0, 10)}, the rule \`${rule}\` no longer finds this, no rule finds anything new, every file it touches still parses, and every import still leads to a file. **Nothing of the project was run**: its own checks have to pass here.`,
      ...(left.length > 0 ? ['', '**Left to you**', '', ...left.map((l) => `- ${l}`)] : []),
      ...(issue ? ['', `Part of #${issue.number}.`] : []),
      '',
      '---',
      `_Written by a language model (${fix.model}), proven by Recurrsive's rules and opened because a person pressed for it. ${link ? `[The opportunity in Recurrsive](${link}). ` : ''}Once it is merged, the next analysis says whether the fix landed._`,
    ].join('\n'),
  };
}
