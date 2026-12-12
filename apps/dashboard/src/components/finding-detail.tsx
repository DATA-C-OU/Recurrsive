"use client";

/**
 * @module Finding detail
 *
 * A rule finding as the engine reported it: confidence with its basis,
 * occurrences, the rule's effort estimate, locations and evidence.
 */

import Link from "next/link";
import { FileCode2 } from "lucide-react";
import { useOpportunityByRule } from "@/hooks/useOpportunityByRule";
import { useProjectHref } from "@/lib/projects-context";
import { Inline } from './inline';
import { Section } from "@/components/page";
import { EvidenceCommits } from "@/components/evidence-commits";
import CategoryBadge, { SeverityBadge } from "@/components/category-badge";
import type { Finding } from "@/lib/api";
import { formatDateTime, formatHours, formatPercent, plural } from "@/lib/format";

function locationLabel(l: Finding["locations"][number]): string {
  if (l.start_line === undefined) return l.file;
  const end = l.end_line && l.end_line !== l.start_line ? `–${l.end_line}` : "";
  return `${l.file}:${l.start_line}${end}`;
}

export default function FindingDetail({ finding: f }: { finding: Finding }) {
  const m = f.metadata ?? {};
  const href = useProjectHref();
  const byRule = useOpportunityByRule();
  const opportunity = m.rule_id ? byRule?.get(m.rule_id) : undefined;
  const effort = m.effort;
  const occurrences = typeof m.occurrences === "number" ? m.occurrences : f.locations.length;
  const estimatedHours =
    effort && typeof effort.baseHours === "number" && typeof effort.perOccurrenceHours === "number"
      ? effort.baseHours + effort.perOccurrenceHours * occurrences
      : undefined;

  return (
    <div className="max-w-5xl space-y-4">
      <header className="glass-card p-5">
        <div className="mb-2 flex flex-wrap items-center gap-2">
          <SeverityBadge severity={f.severity} />
          <CategoryBadge category={f.category} />
          {m.rule_id && (
            <span className="rounded-full border border-white/10 bg-white/5 px-2 py-0.5 text-[11px] text-text-secondary">
              Rule <code>{m.rule_id}</code>
            </span>
          )}
        </div>
        <h2 className="text-xl font-bold text-text-primary">{f.title}</h2>
        <p className="mt-1 text-xs text-text-secondary">
          Analyzer {f.analyzer_id} · detected {formatDateTime(f.created_at)}
        </p>
      </header>

      <Section title="Description">
        <p className="whitespace-pre-line text-sm text-text-primary"><Inline text={f.description} /></p>
      </Section>

      <div className="grid gap-4 md:grid-cols-3">
        <Section title="Confidence">
          <p className="text-lg font-semibold tabular-nums text-text-primary" data-testid="finding-confidence">
            {formatPercent(f.confidence)}
          </p>
          <p className="mt-1 text-sm text-text-secondary">
            {m.confidence_basis ? `Basis: ${m.confidence_basis}` : "The server did not state a basis for this confidence."}
          </p>
        </Section>
        <Section title="Occurrences">
          <p className="text-lg font-semibold tabular-nums text-text-primary">{occurrences}</p>
          <p className="mt-1 text-sm text-text-secondary">Places in the code where the rule matched.</p>
        </Section>
        <Section title="Effort">
          <p className="text-lg font-semibold tabular-nums text-text-primary">
            {estimatedHours !== undefined ? formatHours(estimatedHours) : "Not estimated"}
          </p>
          {effort && estimatedHours !== undefined && (
            <p className="mt-1 text-sm text-text-secondary">
              {formatHours(effort.baseHours)} + {formatHours(effort.perOccurrenceHours)} × {plural(occurrences, "occurrence")}; rule estimate, not measured.
            </p>
          )}
        </Section>
      </div>

      {f.suggested_fix && (
        <Section title="Suggested fix">
          <p className="text-sm text-text-primary">{f.suggested_fix}</p>
        </Section>
      )}

      {Array.isArray(m.quantifiable_with) && m.quantifiable_with.length > 0 && (
        <Section title="Impact" description="Not quantified. These data sources would allow it:">
          <ul className="list-disc space-y-1 pl-5 text-sm text-text-secondary">
            {m.quantifiable_with.map((q) => (
              <li key={q}>{q}</li>
            ))}
          </ul>
        </Section>
      )}

      <Section title={`Locations (${f.locations.length})`}>
        {f.locations.length === 0 ? (
          <p className="text-sm text-text-secondary">No source locations recorded.</p>
        ) : (
          <ul className="space-y-1.5">
            {f.locations.map((l, i) => (
              <li key={`${l.file}-${l.start_line}-${i}`} className="flex items-center gap-2 text-sm">
                <FileCode2 className="h-4 w-4 shrink-0 text-text-secondary" aria-hidden="true" />
                <code className="text-text-primary [overflow-wrap:anywhere]">{locationLabel(l)}</code>
              </li>
            ))}
          </ul>
        )}
      </Section>

      <Section title={`Evidence (${f.evidence.length})`}>
        {f.evidence.length === 0 ? (
          <p className="text-sm text-text-secondary">No evidence recorded.</p>
        ) : (
          <ul className="space-y-2">
            {f.evidence.map((ev) => (
              <li key={ev.id} className="rounded-lg border border-white/10 bg-white/[0.03] p-3 text-sm">
                <p className="text-text-primary">{ev.description}</p>
                <EvidenceCommits evidence={ev} />
                <p className="mt-1 text-xs text-text-secondary">
                  {ev.type} · {ev.source} · detection confidence {formatPercent(ev.confidence)} · collected{" "}
                  {formatDateTime(ev.collected_at)}
                </p>
              </li>
            ))}
          </ul>
        )}
      </Section>

      <p className="text-sm text-text-secondary">
        {opportunity ? (
          <>
            Decided on through its opportunity:{" "}
            <Link href={href(`/opportunities/${encodeURIComponent(opportunity.id)}`)} className="text-blue-300 hover:underline">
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

