"use client";

/**
 * @module Search result
 *
 * What a search found, as every place that shows it draws it: what it is,
 * its name, where it is and how it stands. The page of all results and the
 * palette differ in what holds a row, never in the row.
 */

import { Braces, Lightbulb, ShieldAlert } from 'lucide-react';
import { SeverityBadge } from '@/components/category-badge';
import { PlaceText } from '@/components/code-block';
import { Inline } from '@/components/inline';
import { OpportunityStatusBadge } from '@/components/opportunity-status-badge';
import type { SearchResult } from '@/lib/api';
import { humanize } from '@/lib/format';

const KIND = {
  opportunity: { icon: Lightbulb, path: 'opportunities', many: 'Opportunities' },
  finding: { icon: ShieldAlert, path: 'findings', many: 'Findings' },
  entity: { icon: Braces, path: 'system-map', many: 'Code' },
} as const satisfies Record<SearchResult['type'], unknown>;

/** What a person sees the results of a kind under. */
export const KIND_NAME: Readonly<Record<SearchResult['type'], string>> = { opportunity: KIND.opportunity.many, finding: KIND.finding.many, entity: KIND.entity.many };

/** Its page, under the project's. */
export const resultPath = (r: SearchResult): string => `/${KIND[r.type].path}/${encodeURIComponent(r.id)}`;

export function ResultRow({ result: r }: { result: SearchResult }) {
  const Icon = KIND[r.type].icon;
  // Found by its text and not by its name: what was found in it says why it is here. An entity's text is its place again
  const why = r.type !== 'entity' && r.match !== r.name && r.match !== r.place ? r.match : null;
  return (
    <span className="flex min-w-0 flex-1 items-start gap-3">
      <Icon className="mt-0.5 h-4 w-4 shrink-0 text-muted" aria-hidden="true" />
      <span className="min-w-0 flex-1">
        <span className="block text-sm text-ink wrap-anywhere">{r.name}</span>
        <span className="flex min-w-0 flex-wrap items-center gap-x-3 text-xs text-muted">
          {r.severity && <SeverityBadge severity={r.severity} />}
          {r.entity_type && <span>{humanize(r.entity_type)}</span>}
          {r.status && r.status !== 'proposed' && <OpportunityStatusBadge status={r.status} />}
          {r.place && <span className="min-w-0 font-mono wrap-anywhere"><PlaceText name={r.place} /></span>}
        </span>
        {why && <span className="line-clamp-1 text-xs text-muted"><Inline text={why} /></span>}
      </span>
    </span>
  );
}
