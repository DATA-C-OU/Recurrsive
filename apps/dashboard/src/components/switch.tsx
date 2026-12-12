"use client";

/**
 * @module Switch
 *
 * A setting that takes effect when it is changed: a native checkbox a screen
 * reader announces as a switch, drawn as one, with its state written beside it
 * ("On" / "Off") so it reads without colour. While the change is saved it is
 * disabled and says so; a refusal is said next to it by the caller.
 */

import clsx from "clsx";

export function Switch({
  checked,
  onChange,
  label,
  disabled = false,
  saving = false,
}: {
  checked: boolean;
  onChange: (next: boolean) => void;
  /** What the switch turns on, for a screen reader (the visible text is its state). */
  label: string;
  disabled?: boolean;
  saving?: boolean;
}) {
  return (
    <label className={clsx("inline-flex shrink-0 items-center gap-2 text-xs", disabled || saving ? "cursor-not-allowed" : "cursor-pointer")}>
      <input
        type="checkbox"
        role="switch"
        aria-label={label}
        checked={checked}
        disabled={disabled || saving}
        onChange={(e) => onChange(e.target.checked)}
        className="peer sr-only"
      />
      <span
        aria-hidden="true"
        className={clsx(
          "relative h-5 w-9 rounded-full border transition-colors peer-focus-visible:ring-2 peer-focus-visible:ring-accent-blue",
          checked ? "border-accent-blue/60 bg-accent-blue/70" : "border-white/20 bg-white/10",
          (disabled || saving) && "opacity-50",
        )}
      >
        <span className={clsx("absolute top-0.5 h-3.5 w-3.5 rounded-full bg-white transition-transform", checked ? "translate-x-4" : "translate-x-0.5")} />
      </span>
      <span aria-hidden="true" className="w-12 text-text-secondary">{saving ? "Saving…" : checked ? "On" : "Off"}</span>
    </label>
  );
}
