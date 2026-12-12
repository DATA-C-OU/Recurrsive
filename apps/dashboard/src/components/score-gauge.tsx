"use client";

import { useMemo } from "react";

interface ScoreGaugeProps {
  value: number;
  size?: number;
  strokeWidth?: number;
  label?: string;
  showLabel?: boolean;
}

/** Health index color, distinct from finding severity and opportunity status. */
export function healthScoreColor(value: number): string {
  if (value >= 90) return "var(--rc-success)";
  if (value >= 75) return "var(--rc-info)";
  if (value >= 60) return "var(--rc-warning)";
  if (value >= 40) return "var(--rc-warning)";
  return "var(--rc-danger)";
}

export default function ScoreGauge({
  value,
  size = 120,
  strokeWidth = 8,
  label,
  showLabel = true,
}: ScoreGaugeProps) {
  const clamped = Math.max(0, Math.min(100, value));
  const radius = (size - strokeWidth) / 2;
  const circumference = 2 * Math.PI * radius;
  const progress = useMemo(
    () => circumference - (clamped / 100) * circumference,
    [clamped, circumference]
  );
  const color = healthScoreColor(clamped);

  return (
    <div
      className="relative inline-flex items-center justify-center"
      role="img"
      aria-label={`${label ?? "Score"}: ${clamped} out of 100`}
    >
      <svg width={size} height={size} className="-rotate-90" aria-hidden="true">
        {/* Background track */}
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          stroke="var(--rc-border)"
          strokeWidth={strokeWidth}
        />
        {/* Progress arc */}
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          stroke={color}
          strokeWidth={strokeWidth}
          strokeLinecap="round"
          strokeDasharray={circumference}
          strokeDashoffset={progress}
          style={{
            transition: "stroke-dashoffset var(--rc-duration-slow) var(--rc-ease-standard)",
          }}
        />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center">
        <span
          className="font-bold tabular-nums"
          style={{
            fontSize: size * 0.28,
            color,
          }}
        >
          {clamped}
        </span>
        {showLabel && label && (
          <span
            className="text-text-muted mt-0.5"
            style={{ fontSize: Math.max(size * 0.1, 10) }}
          >
            {label}
          </span>
        )}
      </div>
    </div>
  );
}
