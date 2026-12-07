import clsx from "clsx";
import { humanize } from "@/lib/format";

/** Category colours keyed by the server's lowercase category ids. Text shades meet 4.5:1 on the tinted pill. */
const CATEGORY_STYLES: Record<string, string> = {
  security: "bg-red-500/10 text-red-200 border-red-500/30",
  performance: "bg-blue-500/10 text-blue-200 border-blue-500/30",
  cost: "bg-amber-500/10 text-amber-200 border-amber-500/30",
  architecture: "bg-cyan-500/10 text-cyan-200 border-cyan-500/30",
  reliability: "bg-orange-500/10 text-orange-200 border-orange-500/30",
  documentation: "bg-emerald-500/10 text-emerald-200 border-emerald-500/30",
  developer_experience: "bg-purple-500/10 text-purple-200 border-purple-500/30",
  testing: "bg-green-500/10 text-green-200 border-green-500/30",
  data: "bg-teal-500/10 text-teal-200 border-teal-500/30",
  ai: "bg-pink-500/10 text-pink-200 border-pink-500/30",
};

const DEFAULT_STYLE = "bg-slate-500/15 text-slate-200 border-slate-500/30";

interface CategoryBadgeProps {
  category: string;
  size?: "sm" | "md";
}

export default function CategoryBadge({ category, size = "sm" }: CategoryBadgeProps) {
  const style = CATEGORY_STYLES[category.toLowerCase()] ?? DEFAULT_STYLE;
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
  critical: { pill: "bg-red-500/15 text-red-200", dot: "bg-red-400" },
  high: { pill: "bg-orange-500/15 text-orange-200", dot: "bg-orange-400" },
  medium: { pill: "bg-amber-500/15 text-amber-200", dot: "bg-amber-400" },
  low: { pill: "bg-green-500/15 text-green-200", dot: "bg-green-400" },
  info: { pill: "bg-slate-500/20 text-slate-200", dot: "bg-slate-300" },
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
