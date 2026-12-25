"use client";

/**
 * @module Finding detail
 *
 * A rule finding as the engine reported it: confidence with its basis,
 * occurrences, the rule's effort estimate, locations and evidence.
 */

import Link from "next/link";
import { useOpportunityByRule } from "@/hooks/useOpportunityByRule";
import { useProjectHref } from "@/lib/projects-context";
import { Inline } from './inline';
import { Section } from "@/components/page";
import { Places } from "@/components/cases";
import { placeCount } from "@/components/code-block";
import { AlsoCalled } from "@/components/also-called";
import { EvidenceCommits } from "@/components/evidence-commits";
import CategoryBadge, { SeverityBadge } from "@/components/category-badge";
import type { FindingWithCode } from "@/lib/api";
import { formatCount, formatDateTime, formatHours, formatPercent, plural } from "@/lib/format";

export default function FindingDetail({ finding: f }: { finding: FindingWithCode }) {
  const m = f.metadata ?? {};
  const href = useProjectHref();
  const byRule = useOpportunityByRule();
  const opportunity = m.rule_id ? byRule?.get(m.rule_id) : undefined;
  const effort = m.effort;
  const occurrences = typeof m.occurrences === "number" ? m.occurrences : f.locations.length;
  // The places in the code are shown with their code; what is left is what the finding rests on besides them
  const evidence = f.evidence.filter((ev) => ev.type !== "code");
  // What fixing it takes is estimated for the opportunity, where the decision is made: the figure and the sentence
  // on how it was made are that one's, so a finding never states an effort of its own beside it
  const estimate = opportunity?.effort.estimated_hours;
  const made = opportunity?.assumptions?.find((a) => /^effort\b/i.test(a.trim()));
  const terms = effort && typeof effort.baseHours === "number" && typeof effort.perOccurrenceHours === "number"
    ? `The rule estimates ${formatHours(effort.baseHours)} to start and ${formatHours(effort.perOccurrenceHours)} for each occurrence; not measured.`
    : undefined;

  return (
    <div className="max-w-5xl space-y-4">
      <header className="card p-5">
        <div className="mb-2 flex flex-wrap items-center gap-2">
          <SeverityBadge severity={f.severity} />
          <CategoryBadge category={f.category} />
          {m.rule_id && (
            <span className="rounded-full border border-line bg-surface px-2 py-0.5 text-xs text-muted">
              Rule <code>{m.rule_id}</code>
            </span>
          )}
        </div>
        <h2 className="text-xl font-bold text-ink">{f.title}</h2>
        <p className="mt-1 text-xs text-muted">
          Analyzer {f.analyzer_id} · detected {formatDateTime(f.created_at)}
        </p>
        <AlsoCalled names={m.known_as} />
      </header>

      <Section title="Description">
        <p className="whitespace-pre-line text-sm text-ink"><Inline text={f.description} /></p>
      </Section>

      <Section title={placeCount(f.locations) > 1 ? `Where (${placeCount(f.locations)} places)` : 'Where'} description={f.code_note ? <Inline text={f.code_note} /> : undefined}>
        {f.locations.length === 0
          ? <p className="text-sm text-muted">It is about the project as a whole, not a place in its code.</p>
          : <Places places={f.locations} />}
      </Section>

      <div className="grid gap-4 md:grid-cols-3">
        <Section title="Confidence">
          <p className="text-lg font-semibold tabular-nums text-ink" data-testid="finding-confidence">
            {formatPercent(f.confidence)}
          </p>
          <p className="mt-1 text-sm text-muted">
            {m.confidence_basis ? `Basis: ${m.confidence_basis}` : "The server did not state a basis for this confidence."}
          </p>
        </Section>
        <Section title="Occurrences">
          <p className="text-lg font-semibold tabular-nums text-ink">{formatCount(occurrences)}</p>
          <p className="mt-1 text-sm text-muted">Places in the code where the rule matched.</p>
        </Section>
        <Section title="Effort">
          {(estimate !== undefined || !terms) && (
            <p className="text-lg font-semibold tabular-nums text-ink" data-testid="finding-effort">
              {estimate !== undefined ? formatHours(estimate) : "Not estimated"}
            </p>
          )}
          {estimate !== undefined
            ? <p className="mt-1 text-sm text-muted">For its whole opportunity. {made ?? terms}</p>
            : terms && <p className="text-sm text-muted">{terms}</p>}
        </Section>
      </div>

      {f.suggested_fix && (
        <Section title="Suggested fix">
          <p className="text-sm text-ink">{f.suggested_fix}</p>
        </Section>
      )}

      {Array.isArray(m.quantifiable_with) && m.quantifiable_with.length > 0 && (
        <Section title="Impact" description="Not quantified. These data sources would allow it:">
          <ul className="list-disc space-y-1 pl-5 text-sm text-muted">
            {m.quantifiable_with.map((q) => (
              <li key={q}>{q}</li>
            ))}
          </ul>
        </Section>
      )}

      {evidence.length > 0 && (
        <Section title={`Evidence (${evidence.length})`}>
          <ul className="space-y-2">
            {evidence.map((ev) => (
              <li key={ev.id} className="rounded-lg border border-edge p-3 text-sm">
                <p className="text-ink">{ev.description}</p>
                <EvidenceCommits evidence={ev} />
              </li>
            ))}
          </ul>
        </Section>
      )}

      <p className="text-sm text-muted">
        {opportunity ? (
          <>
            Decided on through its opportunity:{" "}
            <Link href={href(`/opportunities/${encodeURIComponent(opportunity.id)}`)} className="text-link">
              {opportunity.title}
            </Link>
            .
          </>
        ) : (
          "A finding is decided on through the opportunity of its rule, on the Opportunities page."
        )}
      </p>
    </div>
  );
}

