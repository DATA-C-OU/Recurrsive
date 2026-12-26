import clsx from "clsx";
import { humanize } from "@/lib/format";

/** The kind of work, as plain words: it says nothing of severity, rank or impact, so it takes no color. */
export default function CategoryBadge({ category }: { category: string }) {
  return <span className="whitespace-nowrap text-xs text-muted">{humanize(category)}</span>;
}

// ── Severity: one of the five levels the engine states ──

const SEVERITY: Record<string, { text: string; dot: string }> = {
  critical: { text: "text-severity-critical", dot: "bg-severity-critical" },
  high: { text: "text-severity-high", dot: "bg-severity-high" },
  medium: { text: "text-severity-medium", dot: "bg-severity-medium" },
  low: { text: "text-severity-low", dot: "bg-severity-low" },
  info: { text: "text-severity-info", dot: "bg-severity-info" },
};

/** The color of a severity, beside its word. */
export function SeverityDot({ severity }: { severity: string }) {
  return <span className={clsx("h-2 w-2 shrink-0 rounded-full", (SEVERITY[severity] ?? SEVERITY["info"]!).dot)} aria-hidden="true" />;
}

/** The word says it; the color goes with it. */
export function SeverityBadge({ severity }: { severity: string }) {
  const s = SEVERITY[severity] ?? SEVERITY["info"]!;
  return (
    <span className={clsx("inline-flex items-center gap-1.5 whitespace-nowrap text-xs font-semibold", s.text)}>
      <SeverityDot severity={severity} />
      {humanize(severity)}
    </span>
  );
}
