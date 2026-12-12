import clsx from "clsx";
import { humanize } from "@/lib/format";

/** Category colors keyed by the server's lowercase category ids. Text shades meet 4.5:1 on the tinted pill. */
const CATEGORY_STYLE = "bg-card text-text-secondary border-border";

interface CategoryBadgeProps {
  category: string;
  size?: "sm" | "md";
}

export default function CategoryBadge({ category, size = "sm" }: CategoryBadgeProps) {
  const style = CATEGORY_STYLE;
  return (
    <span
      className={clsx(
        "inline-flex items-center whitespace-nowrap rounded-full border font-medium",
        style,
        size === "sm" ? "px-2 py-0.5 text-[11px]" : "px-2.5 py-1 text-xs",
      )}
    >
      {humanize(category)}
    </span>
  );
}

// ── Severity badge ───────────────────────────────────────

const SEVERITY_STYLES: Record<string, { pill: string; dot: string }> = {
  critical: { pill: "bg-severity-critical/10 text-severity-critical", dot: "bg-severity-critical" },
  high: { pill: "bg-severity-high/10 text-severity-high", dot: "bg-severity-high" },
  medium: { pill: "bg-severity-medium/10 text-severity-medium", dot: "bg-severity-medium" },
  low: { pill: "bg-severity-low/10 text-severity-low", dot: "bg-severity-low" },
  info: { pill: "bg-severity-info/10 text-severity-info", dot: "bg-severity-info" },
};

interface SeverityBadgeProps {
  severity: string;
}

export function SeverityBadge({ severity }: SeverityBadgeProps) {
  const s = SEVERITY_STYLES[severity] ?? SEVERITY_STYLES.info;
  return (
    <span className={clsx("inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-[11px] font-semibold uppercase", s.pill)}>
      <span className={clsx("h-1.5 w-1.5 rounded-full", s.dot)} aria-hidden="true" />
      {severity}
    </span>
  );
}
